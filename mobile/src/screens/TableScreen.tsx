import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useKeepAwake } from 'expo-keep-awake'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { supabase } from '../lib/supabase'
import { rank, total } from '../lib/cards'
import { alertTurn, bump, tick, warn } from '../lib/feedback'
import { C, feltOf } from '../lib/themes'
import { useRoom } from '../lib/useRoom'
import type { Player, Room } from '../lib/types'
import PlayingCard from '../components/PlayingCard'
import Hand, { DragCtrl, HAND_H } from '../components/Hand'
import ResultSheet from '../components/ResultSheet'
import SideMenu from '../components/SideMenu'
import { Btn, Chip } from '../components/ui'

type Zone = 'deck' | 'pile' | 'match'
type Rect = { x: number; y: number; w: number; h: number }

type Mock = { room: Room; players: Player[]; scores: Record<string, number>; hand: string[] }
export default function TableScreen({ roomId, me, leave, mock }: { roomId: string; me: string; leave: () => void; mock?: Mock }) {
  if (Platform.OS !== 'web') useKeepAwake()   // Platform.OS never changes at runtime, so the hook order is stable
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const live = useRoom(roomId, me, leave, !!mock)
  const { room, players, scores, hand, reload } = mock ? { ...mock, reload: live.reload } : live
  const [sel, setSel] = useState<number[]>([])
  const [toast, setToast] = useState('')
  const [menu, setMenu] = useState(false)
  const [confirm, setConfirm] = useState<'drop' | 'leave' | null>(null)
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState<number[]>([])
  const [hover, setHover] = useState<Zone | null>(null)
  const pan = useRef(new Animated.ValueXY()).current
  const rects = useRef<Partial<Record<Zone, Rect>>>({})
  const refs = { deck: useRef<any>(null), pile: useRef<any>(null), match: useRef<any>(null) }
  const pulse = useRef(new Animated.Value(0)).current

  const myTurn = !!room && room.status === 'playing' && room.turn === me
  const meP = players.find(p => p.user_id === me)
  const top = room?.pile[room.pile.length - 1]
  const handKey = hand.join(',')

  useEffect(() => { setSel([]) }, [handKey])
  useEffect(() => {
    const l = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 800, useNativeDriver: true }),
    ]))
    l.start(); return () => l.stop()
  }, [pulse])
  const wasMyTurn = useRef(false)
  useEffect(() => { if (myTurn && !wasMyTurn.current) alertTurn(); wasMyTurn.current = myTurn }, [myTurn])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t) }, [toast])
  useEffect(() => { if (room?.status === 'finished' || room?.status === 'ended') bump() }, [room?.status])

  const say = useCallback((m: string) => { setToast(m); warn() }, [])
  const rpc = useCallback(async (fn: string, args: object) => {
    setBusy(true)
    const { error } = await supabase.rpc(fn, { p_room: roomId, ...args })
    setBusy(false)
    if (error) say(error.message); else reload()
    return !error
  }, [roomId, reload, say])

  // ---- playing a turn (from a drop on a zone or a tap on the deck / open card)
  const group = (idx: number) => (sel.includes(idx) ? sel : [idx])
  const play = useCallback((idxs: number[], source: 'deck' | 'pile' | 'none') => {
    if (!room || !myTurn || busy) return
    if (!idxs.length) return say('Select cards first, or drag one onto the deck or open card.')
    if (new Set(idxs.map(i => rank(hand[i]))).size > 1) return say('Discard cards of one rank only.')
    if (source === 'none' && (!top || rank(top) !== rank(hand[idxs[0]]))) return say('Only a card matching the open card can be dropped without drawing.')
    bump()
    rpc('play_turn', { p_idx: idxs, p_source: source })
  }, [room, myTurn, busy, hand, top, rpc, say])

  const zoneAt = (x: number, y: number): Zone | null => {
    for (const z of ['deck', 'pile', 'match'] as Zone[]) {
      const r = rects.current[z]; const pad = 16
      if (r && x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad) return z
    }
    return null
  }
  const ctrl: DragCtrl = {
    start: i => {
      setDrag(group(i)); tick()
      for (const z of ['deck', 'pile', 'match'] as Zone[])
        refs[z].current?.measure((_x: number, _y: number, w: number, h: number, px: number, py: number) => { rects.current[z] = { x: px, y: py, w, h } })
    },
    move: (x, y) => { const z = zoneAt(x, y); setHover(h => (h === z ? h : z)) },
    end: (i, x, y) => {
      const z = zoneAt(x, y); const g = group(i)
      setHover(null)
      Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: false, bounciness: 8 }).start(() => setDrag([]))
      if (z) play(g, z === 'match' ? 'none' : z)
    },
    cancel: () => { setHover(null); setDrag([]); pan.setValue({ x: 0, y: 0 }) },
  }
  const toggle = (i: number) => {
    tick()
    setSel(s => {
      if (s.includes(i)) return s.filter(x => x !== i)
      if (s.length && rank(hand[s[0]]) !== rank(hand[i])) return [i]   // a different rank starts a new selection
      return [...s, i]
    })
  }

  if (!room) return <View style={s.fill}><Text style={s.loading}>Loading room…</Text></View>
  const felt = feltOf(room.theme)
  const name = (id: string) => players.find(p => p.user_id === id)?.name ?? '?'
  const others = players.filter(p => p.user_id !== me)
  const myPts = total(hand, room.joker)
  const spectating = !!meP && (meP.out || (room.status === 'playing' && meP.dropped))
  const dropPenalty = meP?.has_played ? room.middle_drop : room.open_drop
  const handW = width - insets.left - insets.right - 32
  const isHost = room.host === me
  const glow = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.95] })

  const leaveNow = async () => {
    if (!isHost && (room.status === 'lobby' || room.status === 'ended')) await supabase.rpc('leave_room', { p_room: roomId })
    leave()
  }

  return (
    <View style={[s.fill, { backgroundColor: felt.rail, padding: 6, ...({ userSelect: 'none' } as object) }]}>
      <LinearGradient colors={[felt.top, felt.bottom]} style={[s.felt, { paddingTop: Math.max(insets.top, 4), paddingLeft: insets.left + 10, paddingRight: insets.right + 10, paddingBottom: Math.max(insets.bottom, 4) }]}>
        {/* top bar */}
        <View style={s.bar}>
          <Pressable onPress={() => setMenu(true)} hitSlop={10} style={s.burger}><Text style={s.burgerText}>☰</Text></Pressable>
          <Chip>Room {room.code}</Chip>
          {room.round > 0 && <Chip>Round {room.round}</Chip>}
          <Chip tone="gold">Out at {room.game_score}</Chip>
          {room.bet > 0 && <Chip tone="gold">🪙 Pot {room.pot || room.bet * players.length}</Chip>}
          <View style={s.statusSlot}>
            {room.status === 'playing' && (myTurn ? (
              <Animated.View style={[s.turnBanner, { opacity: glow }]}><Text style={s.turnText}>YOUR TURN</Text></Animated.View>
            ) : spectating ? (
              <View style={s.waitBanner}><Text style={s.waitText} numberOfLines={1}>{meP?.out ? "You're out � watching" : 'You dropped � watching'}</Text></View>
            ) : (
              <View style={s.waitBanner}><Text style={s.waitText} numberOfLines={1}>Waiting for {room.turn ? name(room.turn) : '�'}</Text></View>
            ))}
          </View>
          {room.joker && room.status === 'playing' && (
            <View style={s.jokerChip}><Text style={s.jokerText}>Joker  </Text><PlayingCard c={`${room.joker}S`} scale={0.34} zero /></View>
          )}
        </View>

        {/* opponents */}
        <View style={s.seats}>
          {others.map(p => <Seat key={p.user_id} p={p} room={room} score={scores[p.user_id] ?? 0} turn={room.turn === p.user_id} glow={glow} />)}
          {others.length === 0 && <Text style={s.sub}>Waiting for friends to join…</Text>}
        </View>

        {/* centre: deck, open card, match-drop zone */}
        {room.status !== 'lobby' && (
          <View style={s.center}>
            <Zoned zRef={refs.deck} label={`Draw · ${room.deck_count} left`} active={drag.length > 0} hot={hover === 'deck'} onPress={() => play(sel, 'deck')} enabled={myTurn}>
              <PlayingCard back />
            </Zoned>
            <Zoned zRef={refs.pile} label="Take open card" active={drag.length > 0} hot={hover === 'pile'} onPress={() => play(sel, 'pile')} enabled={myTurn}>
              {top ? <PlayingCard c={top} zero={rank(top) === room.joker} /> : <PlayingCard back />}
            </Zoned>
            <Zoned zRef={refs.match} label="Drop, no draw" dashed active={drag.length > 0} hot={hover === 'match'} onPress={() => play(sel, 'none')} enabled={myTurn}
              dim={!!top && sel.length > 0 && rank(hand[sel[0]]) !== rank(top)}>
              <View style={s.matchBox}><Text style={s.matchText}>Same rank{'\n'}as open card</Text></View>
            </Zoned>
          </View>
        )}

        {/* waiting room */}
        {room.status === 'lobby' && (
          <View style={s.lobby}>
            <Text style={s.lobbyTitle}>Waiting for players · {players.length}/6</Text>
            <View style={s.chips}>
              <Chip>Out at {room.game_score}</Chip><Chip>Full count {room.full_count}</Chip><Chip>Open drop {room.open_drop}</Chip>
              <Chip>Middle drop {room.middle_drop}</Chip><Chip>Tie {room.tie_value}</Chip><Chip tone="gold">Bet {room.bet}</Chip>
            </View>
            <Text style={s.sub}>Share the code <Text style={{ color: C.gold, fontWeight: '900', fontSize: 18 }}>{room.code}</Text> with your friends. {players.map(p => p.name).join(', ')} {players.length > 1 ? 'are' : 'is'} here.</Text>
            {isHost
              ? <Btn kind="gold" disabled={players.length < 2 || busy} label="Deal 7 cards and start" onPress={() => rpc('start_game', {})} />
              : <Text style={s.sub}>Waiting for the host to start…</Text>}
          </View>
        )}

        {!!toast && <View style={s.toastWrap} pointerEvents="none"><View style={s.toast}><Text style={s.toastText}>{toast}</Text></View></View>}

        {/* my area */}
        <View style={s.mine}>
          <View style={s.me}>
            <Text style={s.meName}>{meP?.name ?? 'You'}{isHost ? ' 👑' : ''}</Text>
            <Text style={s.meScore}>{scores[me] ?? 0}<Text style={s.meOf}> / {room.game_score}</Text></Text>
            {room.status === 'playing' && !spectating && <Text style={s.mePts}>Hand: {myPts} pts</Text>}
          </View>
          {myTurn && <Animated.View pointerEvents="none" style={[s.handGlow, { opacity: glow, borderColor: C.gold }]} />}
          <Hand cards={hand} joker={room.joker} selected={sel} enabled={myTurn && !busy} width={Math.max(200, handW - 110)} dragGroup={drag} pan={pan} ctrl={ctrl} onToggle={toggle} />
          <View style={s.actions}>
            {myTurn && myPts <= 10 && (
              <Pressable onPress={() => { bump(); rpc('show_hand', {}) }} style={s.show}>
                <Text style={s.showText}>SHOW</Text><Text style={s.showSub}>{myPts} pts</Text>
              </Pressable>
            )}
          </View>
        </View>

        {(room.status === 'finished' || room.status === 'ended') && (
          <ResultSheet room={room} players={players} scores={scores} me={me} busy={busy} onNext={() => rpc('start_game', {})} />
        )}

        {confirm && (
          <View style={s.confirmBack}>
            <View style={s.confirmBox}>
              <Text style={s.confirmTitle}>{confirm === 'drop' ? 'Drop this round?' : 'Leave the room?'}</Text>
              <Text style={s.sub}>{confirm === 'drop'
                ? `You'll add ${dropPenalty} points (${meP?.has_played ? 'middle' : 'open'} drop) and sit out until the next round.`
                : room.status === 'playing' ? 'The game keeps going. Join again with the room code to come back.' : 'You can rejoin with the room code.'}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Btn kind="ghost" label="Cancel" onPress={() => setConfirm(null)} style={{ flex: 1 }} />
                <Btn kind="danger" label={confirm === 'drop' ? 'Drop' : 'Leave'} style={{ flex: 1 }}
                  onPress={() => { const c = confirm; setConfirm(null); if (c === 'drop') rpc('drop_game', {}); else leaveNow() }} />
              </View>
            </View>
          </View>
        )}
      </LinearGradient>
      <SideMenu me={me} visible={menu} onClose={() => setMenu(false)}
        table={{ canDrop: myTurn, dropPenalty, onDrop: () => setConfirm('drop'), onLeave: () => setConfirm('leave') }} />
    </View>
  )
}

function Zoned({ zRef, label, children, active, hot, dashed, dim, enabled, onPress }: {
  zRef: React.RefObject<any>; label: string; children: React.ReactNode; active: boolean; hot: boolean
  dashed?: boolean; dim?: boolean; enabled: boolean; onPress: () => void
}) {
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <Pressable onPress={enabled ? onPress : undefined}>
        <View ref={zRef} collapsable={false} style={[s.zone, active && enabled && s.zoneActive, hot && s.zoneHot, dashed && s.zoneDashed, dim && { opacity: 0.45 }]}>{children}</View>
      </Pressable>
      <Text style={[s.zoneLabel, hot && { color: C.gold }]}>{label}</Text>
    </View>
  )
}

function Seat({ p, room, score, turn, glow }: { p: Player; room: Room; score: number; turn: boolean; glow: Animated.AnimatedInterpolation<number> }) {
  const pct = Math.min(1, score / Math.max(1, room.game_score))
  const dead = p.out || (room.status === 'playing' && p.dropped)
  return (
    <View style={[s.seat, turn && s.seatTurn, dead && { opacity: 0.5 }]}>
      {turn && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.seatGlow, { opacity: glow }]} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text style={s.seatName} numberOfLines={1}>{p.name}{room.host === p.user_id ? ' 👑' : ''}</Text>
        {p.out ? <Text style={[s.seatTag, { color: C.danger }]}>OUT</Text>
          : room.status === 'playing' && p.dropped ? <Text style={[s.seatTag, { color: C.sub }]}>DROP</Text>
          : turn ? <Text style={[s.seatTag, { color: C.gold }]}>PLAYING…</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {Array.from({ length: Math.min(p.card_count, 8) }).map((_, i) => <PlayingCard key={i} back scale={0.3} style={{ marginLeft: i ? -11 : 0 }} />)}
        {p.card_count > 0 && <Text style={s.seatCount}> {p.card_count}</Text>}
      </View>
      <Text style={s.seatScore}>{score} <Text style={{ color: C.sub, fontWeight: '600' }}>/ {room.game_score}</Text></Text>
      <View style={s.track}><View style={[s.trackFill, { width: `${pct * 100}%`, backgroundColor: pct > 0.8 ? C.danger : pct > 0.55 ? C.gold : C.good }]} /></View>
    </View>
  )
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  felt: { flex: 1, borderRadius: 22, overflow: 'visible' },
  loading: { color: C.text, margin: 40 },
  sub: { color: '#d1e2d8', fontSize: 13, textAlign: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36 },
  burger: { width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  burgerText: { color: C.text, fontSize: 18 },
  jokerChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  jokerText: { color: C.gold, fontWeight: '800', fontSize: 11 },
  seats: { flexDirection: 'row', gap: 8, justifyContent: 'center', minHeight: 70, marginTop: 4 },
  seat: { flex: 1, maxWidth: 150, backgroundColor: 'rgba(0,0,0,0.38)', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5, borderWidth: 1, borderColor: C.line, gap: 2, overflow: 'hidden' },
  seatTurn: { borderColor: C.gold },
  seatGlow: { backgroundColor: 'rgba(245,196,81,0.2)' },
  seatName: { color: C.text, fontWeight: '800', fontSize: 12, flexShrink: 1 },
  seatTag: { fontSize: 8, fontWeight: '900' },
  seatCount: { color: C.sub, fontSize: 11, fontWeight: '700' },
  seatScore: { color: C.text, fontWeight: '900', fontSize: 13 },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  trackFill: { height: 4, borderRadius: 2 },
  center: { flex: 1, flexDirection: 'row', gap: 26, alignItems: 'center', justifyContent: 'center' },
  zone: { padding: 6, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  zoneActive: { borderColor: 'rgba(245,196,81,0.55)', backgroundColor: 'rgba(245,196,81,0.08)' },
  zoneHot: { borderColor: C.gold, backgroundColor: 'rgba(245,196,81,0.28)', transform: [{ scale: 1.06 }] },
  zoneDashed: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.3)' },
  zoneLabel: { color: '#d1e2d8', fontSize: 11, fontWeight: '700' },
  matchBox: { width: 62, height: 88, alignItems: 'center', justifyContent: 'center' },
  matchText: { color: C.sub, fontSize: 10, textAlign: 'center' },
  lobby: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  lobbyTitle: { color: C.text, fontSize: 20, fontWeight: '900' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  statusSlot: { flex: 1, alignItems: 'center' },
  toastWrap: { position: 'absolute', left: 0, right: 0, top: '46%', alignItems: 'center', zIndex: 60 },
  turnBanner: { backgroundColor: C.gold, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 6, shadowColor: C.gold, shadowOpacity: 1, shadowRadius: 14, elevation: 10 },
  turnText: { color: '#2b1d00', fontWeight: '900', letterSpacing: 2, fontSize: 14 },
  waitBanner: { backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 5 },
  waitText: { color: C.text, fontSize: 12, fontWeight: '700' },
  toast: { backgroundColor: '#7f1d1d', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 6, maxWidth: 420 },
  toastText: { color: '#fff', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  mine: { height: HAND_H + 6, flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  me: { width: 92, paddingBottom: 12, gap: 2 },
  meName: { color: C.text, fontWeight: '800', fontSize: 13 },
  meScore: { color: C.gold, fontWeight: '900', fontSize: 22 },
  meOf: { color: C.sub, fontSize: 11, fontWeight: '600' },
  mePts: { color: C.sub, fontSize: 11 },
  handGlow: { position: 'absolute', left: 96, right: 100, bottom: 0, height: 64, borderRadius: 16, borderWidth: 2, backgroundColor: 'rgba(245,196,81,0.12)' },
  actions: { width: 92, alignItems: 'center', paddingBottom: 14 },
  show: { backgroundColor: C.gold, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 10, alignItems: 'center', shadowColor: C.gold, shadowOpacity: 0.9, shadowRadius: 10, elevation: 10 },
  showText: { color: '#2b1d00', fontWeight: '900', fontSize: 16, letterSpacing: 1 },
  showSub: { color: '#2b1d00', fontSize: 10, fontWeight: '700' },
  confirmBack: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center', zIndex: 300 },
  confirmBox: { width: 340, backgroundColor: C.panelSolid, borderRadius: 18, padding: 18, gap: 12, borderWidth: 1, borderColor: C.line },
  confirmTitle: { color: C.text, fontWeight: '900', fontSize: 18, textAlign: 'center' },
})
