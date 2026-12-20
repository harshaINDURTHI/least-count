import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { AccessToken, TrackSource } from 'npm:livekit-server-sdk@2.21.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const respond = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)

  const authorization = req.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return respond({ error: 'Authentication required' }, 401)

  const projectUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const liveKitUrl = Deno.env.get('LIVEKIT_URL')
  const liveKitApiKey = Deno.env.get('LIVEKIT_API_KEY')
  const liveKitApiSecret = Deno.env.get('LIVEKIT_API_SECRET')
  if (!projectUrl || !anonKey || !serviceRoleKey || !liveKitUrl || !liveKitApiKey || !liveKitApiSecret) {
    return respond({ error: 'Voice service configuration is incomplete' }, 500)
  }

  let liveKitProtocol: string
  try {
    liveKitProtocol = new URL(liveKitUrl).protocol
  } catch {
    return respond({ error: 'Voice service URL is invalid' }, 500)
  }
  if (liveKitProtocol !== 'wss:') return respond({ error: 'Voice service URL must use secure WebSockets' }, 500)

  const accessToken = authorization.slice('Bearer '.length)
  const caller = createClient(projectUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await caller.auth.getUser(accessToken)
  if (authError || !authData.user) return respond({ error: 'Invalid session' }, 401)

  let body: Record<string, unknown>
  try {
    const input: unknown = await req.json()
    if (!isRecord(input)) return respond({ error: 'Request body must be an object' }, 400)
    body = input
  } catch {
    return respond({ error: 'Invalid JSON body' }, 400)
  }

  const roomId = typeof body.roomId === 'string' ? body.roomId : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomId)) {
    return respond({ error: 'A valid room ID is required' }, 400)
  }

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).schema('least_count')
  const { data: member, error: memberError } = await admin
    .from('room_players')
    .select('name')
    .eq('room_id', roomId)
    .eq('user_id', authData.user.id)
    .maybeSingle()
  if (memberError) {
    console.error('Unable to verify room membership for voice token')
    return respond({ error: 'Unable to verify room membership' }, 500)
  }
  if (!member) return respond({ error: 'You are not a member of this room' }, 403)

  const token = new AccessToken(liveKitApiKey, liveKitApiSecret, {
    identity: authData.user.id,
    name: member.name,
    ttl: '8h',
  })
  token.addGrant({
    roomJoin: true,
    room: `least-count-${roomId}`,
    canPublishSources: [TrackSource.MICROPHONE],
    canSubscribe: true,
    canPublishData: false,
  })

  try {
    return respond({ serverUrl: liveKitUrl, token: await token.toJwt() })
  } catch {
    console.error('Unable to sign LiveKit room token')
    return respond({ error: 'Unable to create voice session' }, 500)
  }
})
