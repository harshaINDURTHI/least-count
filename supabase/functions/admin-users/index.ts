import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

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
  if (!projectUrl || !anonKey || !serviceRoleKey) {
    return respond({ error: 'Server auth configuration is incomplete' }, 500)
  }

  const token = authorization.slice('Bearer '.length)
  const caller = createClient(projectUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await caller.auth.getUser(token)
  if (authError || !authData.user) return respond({ error: 'Invalid session' }, 401)

  const { data: isAdmin, error: roleError } = await caller.schema('least_count').rpc('is_admin')
  if (roleError) return respond({ error: 'Unable to verify admin access' }, 500)
  if (!isAdmin) return respond({ error: 'Admin access required' }, 403)

  let input: Record<string, unknown>
  try {
    const body: unknown = await req.json()
    if (!isRecord(body)) return respond({ error: 'Request body must be an object' }, 400)
    input = body
  } catch {
    return respond({ error: 'Invalid JSON body' }, 400)
  }

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).schema('least_count')

  if (input.action === 'invite') {
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
    const username = typeof input.username === 'string' ? input.username.trim() : ''
    if (!email || !username) return respond({ error: 'Email and player name are required' }, 400)
    const { error } = await admin.auth.admin.inviteUserByEmail(email, { data: { username } })
    if (error) return respond({ error: error.message }, 400)
    return respond({ ok: true })
  }

  const userId = typeof input.userId === 'string' ? input.userId : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return respond({ error: 'A valid user ID is required' }, 400)
  }
  if (userId === authData.user.id) return respond({ error: 'You cannot disable your own admin account' }, 400)
  if (input.action !== 'disable' && input.action !== 'enable') {
    return respond({ error: 'Unsupported action' }, 400)
  }

  const disabled = input.action === 'disable'
  const { error: profileError } = await admin.rpc('admin_set_user_disabled', {
    p_user_id: userId,
    p_disabled: disabled,
  })
  if (profileError) return respond({ error: profileError.message }, 400)

  const { error: accountError } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: disabled ? '876000h' : 'none',
  })
  if (accountError) {
    const { error: rollbackError } = await admin.rpc('admin_set_user_disabled', {
      p_user_id: userId,
      p_disabled: !disabled,
    })
    return respond({
      error: rollbackError
        ? `${accountError.message}; profile status rollback failed: ${rollbackError.message}`
        : accountError.message,
    }, 400)
  }

  return respond({ ok: true })
})
