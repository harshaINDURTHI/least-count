import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useKeepAwake } from 'expo-keep-awake'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { supabase } from '../lib/supabase'
import { rank, total } from '../lib/cards'
import { alertTurn, bump, tick, useGameSounds, warn } from '../lib/feedback'
import { feltOf, useAppColors, usePrefs } from '../lib/themes'
import { useRoom } from '../lib/useRoom'
import useReducedMotion from '../lib/useReducedMotion'
import type { Player, Room } from '../lib/types'
import PlayingCard from '../components/PlayingCard'
import Hand, { DragCtrl, HAND_H } from '../components/Hand'
import ResultSheet from '../components/ResultSheet'
import RoomVoice from '../components/RoomVoice'
import SideMenu from '../components/SideMenu'
import { Btn, Chip } from '../components/ui'

type Zone = 'deck' | 'pile'
type Rect = { x: number; y: number; w: number; h: number }
type PendingPlay = { zone: Zone; cards: number[] }
type ReactionReceipt = { at: string; receivedAt: number }
const REACTIONS = ['👏', '😂', '😮', '🔥', '❤️', '😎'] as const

type Mock = { room: Room; players: Player[]; scores: Record<string, number>; hand: string[] }
export default function TableScreen({ roomId, me, leave, mock }: { roomId: string; me: string; leave: () => void; mock?: Mock }) {
  if (Platform.OS !== 'web') useKeepAwake()   // Platform.OS never changes at runtime, so the hook order is stable
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  const reduceMotion = useReducedMotion()
  const { prefs } = usePrefs()
  const sounds = useGameSounds(prefs.soundEnabled)
  const live = useRoom(roomId, me, leave, !!mock)
  const { room, players, scores, hand, loadError, reload } = mock ? { ...mock, loadError: live.loadError, reload: live.reload } : live
  const [sel, setSel] = useState<number[]>([])
  const [toast, setToast] = useState('')
  const [menu, setMenu] = useState(false)
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false)
  const [reactionBusy, setReactionBusy] = useState(false)
  const [reactionReceipts, setReactionReceipts] = useState<Record<string, ReactionReceipt>>({})
  const [reactionNow, setReactionNow] = useState(Date.now)
  const [confirm, setConfirm] = useState<'drop' | 'exit-room' | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingPlay, setPendingPlay] = useState<PendingPlay | null>(null)
  const [drag, setDrag] = useState<number[]>([])
  const [hover, setHover] = useState<Zone | null>(null)
  const [clockNow, setClockNow] = useState(Date.now)
  const pan = useRef(new Animated.ValueXY()).current
  const rects = useRef<Partial<Record<Zone, Rect>>>({})
  const refs = { deck: useRef<any>(null), pile: useRef<any>(null) }
  const pulse = useRef(new Animated.Value(0)).current
  const timeoutAttempt = useRef('')

  const myTurn = !!room && room.status === 'playing' && room.turn === me
  const meP = players.find(p => p.user_id === me)
  const top = room?.pile[room.pile.length - 1]
  const turnSeconds = room?.turn_seconds ?? 60
  const turnStartedAt = room?.turn_started_at
  const turnStartedAtMs = turnStartedAt ? Date.parse(turnStartedAt) : NaN
  const turnSecondsLeft = Number.isFinite(turnStartedAtMs)
    ? Math.max(0, Math.ceil((turnStartedAtMs + turnSeconds * 1000 - clockNow) / 1000))
    : turnSeconds
  const handKey = hand.join(',')
  const compactTable = height < 400
  const handScale = compactTable ? 0.88 : 1
  const centerCardScale = compactTable ? 0.82 : 1

  useLayoutEffect(() => {
    setSel([])
    setDrag([])
    setHover(null)
    setPendingPlay(null)
    pan.stopAnimation()
    pan.setValue({ x: 0, y: 0 })
  }, [handKey, pan])
  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0.55)
      return
    }
    const l = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 800, useNativeDriver: true }),
    ]))
    l.start(); return () => l.stop()
  }, [pulse, reduceMotion])
  const wasMyTurn = useRef(false)
  useEffect(() => { if (myTurn && !wasMyTurn.current) { alertTurn(); sounds.turn() }; wasMyTurn.current = myTurn }, [myTurn, sounds.turn])
  useEffect(() => {
    if (room?.status !== 'playing') return
    const timer = setInterval(() => setClockNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [room?.status, room?.turn_started_at])
  const turnKey = room?.turn_started_at && room.turn ? `${room.turn}:${room.turn_started_at}` : ''
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t) }, [toast])
  useEffect(() => {
    const receivedAt = Date.now()
    setReactionReceipts(current => {
      let next = current
      for (const player of players) {
        if (!player.reaction_emoji || !player.reaction_at || current[player.user_id]?.at === player.reaction_at) continue
        if (next === current) next = { ...current }
        next[player.user_id] = { at: player.reaction_at, receivedAt }
      }
      return next
    })
  }, [players])
  useEffect(() => { setReactionNow(Date.now()) }, [reactionReceipts])
  useEffect(() => {
    const expiries = Object.values(reactionReceipts)
      .map(reaction => reaction.receivedAt + 2600)
      .filter(expiry => expiry > reactionNow)
    if (!expiries.length) return
    const timer = setTimeout(() => setReactionNow(Date.now()), Math.max(0, Math.min(...expiries) - Date.now()))
    return () => clearTimeout(timer)
  }, [reactionReceipts, reactionNow])
  const previousRoomStatus = useRef<Room['status'] | null>(null)
  useEffect(() => {
    if (!room || previousRoomStatus.current === room.status) return
    previousRoomStatus.current = room.status
    if (room.status === 'finished' || room.status === 'ended') bump()
    if (room.status === 'finished') sounds.result()
  }, [room?.status, sounds.result])

  const say = useCallback((m: string) => { setToast(m); warn(); sounds.error() }, [sounds.error])
  const sayRef = useRef(say)
  sayRef.current = say
  useEffect(() => {
    if (!room || mock || room.status !== 'playing' || !turnKey || turnSecondsLeft > 0) return
    if (timeoutAttempt.current === turnKey) return
    timeoutAttempt.current = turnKey
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let errorShown = false
    const expireTurn = async () => {
      if (cancelled) return
      try {
        const { data, error } = await supabase.rpc('timeout_turn', { p_room: roomId })
        if (cancelled) return
        if (error) {
          if (!errorShown) sayRef.current(error.message)
          errorShown = true
          retryTimer = setTimeout(() => void expireTurn(), 5000)
        } else if (data === false) {
          retryTimer = setTimeout(() => void expireTurn(), 1000)
        } else {
          void reload()
        }
      } catch (error) {
        if (cancelled) return
        if (!errorShown) sayRef.current(error instanceof Error ? error.message : 'The timed-out turn could not be completed.')
        errorShown = true
        retryTimer = setTimeout(() => void expireTurn(), 5000)
      }
    }
    void expireTurn()
    return () => {
      cancelled = true
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [mock, reload, room?.status, room?.turn, roomId, turnKey, turnSecondsLeft])
  const rpc = useCallback(async (fn: string, args: object) => {
    if (busy) return false
    setBusy(true)
    try {
      const { error } = await supabase.rpc(fn, { p_room: roomId, ...args })
      if (error) say(error.message)
      return !error
    } catch (error) {
      say(error instanceof Error ? error.message : 'That action could not be completed. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }, [roomId, say, busy])
  const sendReaction = useCallback(async (emoji: string) => {
    if (reactionBusy) return
    setReactionBusy(true)
    try {
      const { error } = await supabase.rpc('react_to_room', { p_room: roomId, p_emoji: emoji })
      if (error) say(error.message)
      else {
        setReactionPickerOpen(false)
        void reload()
      }
    } catch (error) {
      say(error instanceof Error ? error.message : 'Could not send that reaction.')
    } finally {
      setReactionBusy(false)
    }
  }, [reactionBusy, reload, roomId, say])
  const chooseQuit = async () => {
    if (await rpc('set_next_round_choice', { p_choice: 'quit' })) void reload()
  }

  // ---- playing a turn (from a drop on a zone or a tap on the deck / open card)
  const group = (idx: number) => {
    const validSelection = sel.filter(i => Number.isInteger(i) && i >= 0 && i < hand.length)
    return validSelection.includes(idx) ? validSelection : [idx]
  }
  const play = useCallback(async (idxs: number[], source: 'deck' | 'pile'): Promise<boolean> => {
    if (!room || !myTurn || busy) return false
    if (!idxs.length) { say('Select cards first, or drag one onto the deck or open card.'); return false }
    const cards = idxs.map(i => hand[i]).filter((card): card is string => typeof card === 'string')
    if (cards.length !== idxs.length) {
      setSel([])
      say('Your hand changed. Select your cards again.')
      return false
    }
    if (new Set(cards.map(rank)).size > 1) { say('Discard cards of one rank only.'); return false }
    const resolvedSource = source === 'pile' && top && rank(top) === rank(cards[0]) ? 'none' : source
    if (resolvedSource === 'none' && (!top || rank(top) !== rank(cards[0]))) {
      say('Only a card matching the open card can be dropped without drawing.')
      return false
    }
    bump()
    sounds.place()
    setPendingPlay({ zone: source, cards: idxs })
    const success = await rpc('play_turn', { p_idx: idxs, p_source: resolvedSource })
    if (!success) {
      setPendingPlay(null)
      return false
    }
    setSel([])
    setDrag([])
    setHover(null)
    pan.setValue({ x: 0, y: 0 })
    void reload()
    return true
  }, [room, myTurn, busy, hand, top, rpc, say, sounds.place, pan, reload])
  const returnDragToHand = useCallback(() => {
    Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true, bounciness: 8 })
      .start(({ finished }) => { if (finished) setDrag([]) })
  }, [pan])

  const zoneAt = (x: number, y: number): Zone | null => {
    for (const z of ['deck', 'pile'] as Zone[]) {
      const r = rects.current[z]; const pad = 16
      if (r && x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad) return z
    }
    return null
  }
  const ctrl: DragCtrl = {
    start: i => {
      setDrag(group(i)); tick(); sounds.select()
      for (const z of ['deck', 'pile'] as Zone[])
        refs[z].current?.measure((_x: number, _y: number, w: number, h: number, px: number, py: number) => { rects.current[z] = { x: px, y: py, w, h } })
    },
    move: (x, y) => { const z = zoneAt(x, y); setHover(h => (h === z ? h : z)) },
    end: (i, x, y) => {
      const z = zoneAt(x, y); const g = group(i)
      setHover(null)
      if (!z) {
        returnDragToHand()
        return
      }
      void play(g, z).then(success => {
        if (!success) returnDragToHand()
      })
    },
    cancel: () => { setHover(null); setDrag([]); pan.setValue({ x: 0, y: 0 }) },
  }
  const toggle = (i: number) => {
    if (typeof hand[i] !== 'string') return
    tick(); sounds.select()
    setSel(s => {
      const validSelection = s.filter(index => Number.isInteger(index) && index >= 0 && index < hand.length)
      if (validSelection.includes(i)) return validSelection.filter(x => x !== i)
      if (validSelection.length && rank(hand[validSelection[0]]) !== rank(hand[i])) return [i]
      return [...validSelection, i]
    })
  }

  if (!room) return (
    <View style={s.loadingScreen}>
      {loadError ? null : <ActivityIndicator color={colors.gold} />}
      <Text style={s.loading}>{loadError ? 'The table could not be reached.' : 'Rejoining your table…'}</Text>
      {loadError ? <Text style={s.sub}>{loadError}</Text> : null}
      {loadError ? <Btn kind="gold" label="Try again" onPress={() => void reload()} /> : null}
      <Btn kind="ghost" label="Back to lobby" onPress={leave} />
    </View>
  )
  const felt = feltOf(room.theme)
  const name = (id: string) => players.find(p => p.user_id === id)?.name ?? '?'
  const activeReaction = (p?: Player) => {
    if (!p?.reaction_emoji || !p.reaction_at) return null
    const received = reactionReceipts[p.user_id]
    if (!received || received.at !== p.reaction_at) return null
    const age = reactionNow - received.receivedAt
    return age >= 0 && age < 2600 ? p.reaction_emoji : null
  }
  const mySeat = meP?.seat ?? 0
  const others = players
    .filter(p => p.user_id !== me)
    .sort((a, b) => ((a.seat - mySeat + 6) % 6) - ((b.seat - mySeat + 6) % 6))
  const myPts = total(hand, room.joker)
  const spectating = !!meP && (meP.out || (room.status === 'playing' && meP.dropped))
  const canShow = myTurn && myPts <= room.show_limit && !busy
  const dropPenalty = meP?.has_played ? room.middle_drop : room.open_drop
  const handW = Math.max(200, width - insets.left - insets.right - 32 - 190)
  const isHost = room.host === me
  const glow = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.95] })

  const leaveNow = async () => {
    if (confirm === 'exit-room' && await rpc('exit_room', {})) leave()
  }

  return (
    <View style={[s.fill, { backgroundColor: felt.rail, padding: 6, ...({ userSelect: 'none' } as object) }]}>
      <LinearGradient colors={[felt.top, felt.bottom]} style={[s.felt, { paddingTop: Math.max(insets.top, 4), paddingLeft: insets.left + 10, paddingRight: insets.right + 10, paddingBottom: Math.max(insets.bottom, 4) }]}>
        {/* top bar */}
        <View style={s.bar}>
          <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Open profile and table options" style={s.burger}>
            <Text style={s.burgerText} accessibilityElementsHidden>☰</Text>
          </Pressable>
          <Chip>Room {room.code}</Chip>
          {room.round > 0 && <Chip>Round {room.round}</Chip>}
          <Chip tone="gold">Out at {room.game_score}</Chip>
          {room.bet > 0 && <Chip tone="gold">🪙 Pot {room.pot || room.bet * players.length}</Chip>}
          <RoomVoice roomId={roomId} disabled={!!mock} onError={say} />
          <View style={s.reactionWrap}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose a player reaction"
              accessibilityState={{ expanded: reactionPickerOpen }}
              onPress={() => setReactionPickerOpen(open => !open)}
              style={s.reactionButton}
            >
              <Text style={s.reactionButtonText}>😊</Text>
            </Pressable>
            {reactionPickerOpen ? (
              <View style={s.reactionPicker}>
                {REACTIONS.map(emoji => (
                  <Pressable
                    key={emoji}
                    accessibilityRole="button"
                    accessibilityLabel={`Send ${emoji} reaction`}
                    accessibilityState={{ disabled: reactionBusy }}
                    disabled={reactionBusy}
                    onPress={() => { void sendReaction(emoji) }}
                    style={[s.reactionOption, reactionBusy && s.reactionDisabled]}
                  >
                    <Text style={s.reactionOptionText}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
          <View style={s.statusSlot}>
            {room.status === 'playing' && (myTurn ? (
              <>
                <Animated.View style={[s.turnBanner, { opacity: glow }]}><Text style={s.turnText}>YOUR TURN · {turnSecondsLeft}s</Text></Animated.View>
              </>
            ) : spectating ? (
              <View style={s.waitBanner}><Text style={s.waitText} numberOfLines={1}>{meP?.out ? "You're out - watching" : 'You dropped - watching'} · {turnSecondsLeft}s</Text></View>
            ) : (
              <View style={s.waitBanner}><Text style={s.waitText} numberOfLines={1}>Waiting for {room.turn ? name(room.turn) : 'a player'} · {turnSecondsLeft}s</Text></View>
            ))}
          </View>
          {loadError ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Retry room sync" onPress={() => void reload()} style={s.syncError}>
              <Text style={s.syncErrorText}>Connection issue · Tap to retry</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={s.tableStage}>
          <View pointerEvents="none" style={s.tableSurface} />
          {others.map((p, index) => (
            <View
              key={p.user_id}
              style={[s.seatAnchor, seatAnchor(index, others.length, width), activeReaction(p) ? s.seatReaction : null]}
            >
              <Seat
                p={p}
                room={room}
                score={scores[p.user_id] ?? 0}
                turn={room.turn === p.user_id}
                reaction={activeReaction(p)}
                reactionSide={reactionSideForSeat(index, others.length)}
              />
            </View>
          ))}
          {room.status === 'lobby' ? (
            <View style={[s.lobby, { paddingHorizontal: width < 600 ? 12 : 100 }]}>
              <Text style={s.lobbyTitle}>Waiting for players · {players.length}/6</Text>
              <View style={s.chips}>
                <Chip>Out at {room.game_score}</Chip><Chip>Full count {room.full_count}</Chip><Chip>Open drop {room.open_drop}</Chip>
                <Chip>Middle drop {room.middle_drop}</Chip><Chip>Tie {room.tie_value}</Chip><Chip>Show ≤{room.show_limit}</Chip><Chip>Turn {room.turn_seconds}s</Chip>
                <Chip tone="gold">Bet {room.bet}</Chip>
              </View>
              <Text style={s.sub}>
                Share code <Text style={s.roomCode}>{room.code}</Text> with your friends. {players.map(p => p.name).join(', ')}
              </Text>
              {isHost
                ? <Btn kind="gold" disabled={players.length < 2 || busy} label="Deal 7 cards and start" onPress={() => rpc('start_game', {})} />
                : <Text style={s.sub}>Waiting for the host to start…</Text>}
            </View>
          ) : (
            <View style={s.centerPanel}>
              <View style={[s.center, { gap: width < 600 ? 8 : 18 }]}>
                <Zoned zRef={refs.deck} label={`Draw · ${room.deck_count} left`} active={drag.length > 0 && !pendingPlay} hot={hover === 'deck' && !pendingPlay} pending={pendingPlay?.zone === 'deck'} onPress={() => play(sel, 'deck')} enabled={myTurn && !busy}>
                  <PlayingCard back scale={centerCardScale} />
                </Zoned>
                <Zoned zRef={refs.pile} label="Take open card" active={drag.length > 0 && !pendingPlay} hot={hover === 'pile' && !pendingPlay} pending={pendingPlay?.zone === 'pile'} onPress={() => play(sel, 'pile')} enabled={myTurn && !busy}>
                  {top ? <PlayingCard c={top} zero={rank(top) === room.joker} jokerLabel={rank(top) === room.joker} scale={centerCardScale} /> : <PlayingCard back scale={centerCardScale} />}
                </Zoned>
              </View>
              {room.joker && (
                <View style={s.jokerRank} accessibilityLabel={`Joker rank ${room.joker}`}>
                  <Text style={s.jokerRankLabel}>JOKER RANK</Text>
                  <Text style={s.jokerRankValue}>{room.joker}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {!!toast && <View style={s.toastWrap} pointerEvents="none"><View style={s.toast} accessibilityLiveRegion="assertive"><Text style={s.toastText}>{toast}</Text></View></View>}

        {/* my area */}
        <View style={[s.mine, { height: HAND_H * handScale + 6 }]}>
          <View style={[s.me, activeReaction(meP) ? s.meReaction : null]}>
            {activeReaction(meP) ? (
              <View style={s.myReactionBubble} pointerEvents="none"><Text style={s.reactionEmoji}>{activeReaction(meP)}</Text></View>
            ) : null}
            <Text style={s.meName} numberOfLines={1} ellipsizeMode="tail">{meP?.name ?? 'You'}{isHost ? ' 👑' : ''}</Text>
            <Text style={s.meScore}>{scores[me] ?? 0}</Text>
            {room.status === 'playing' && !spectating && <Text style={s.mePts}>Hand: {myPts} pts</Text>}
          </View>
          <Hand
            cards={hand}
            joker={room.joker}
            selected={sel}
            enabled={myTurn && !busy}
            width={handW}
            dragGroup={drag}
            pendingCards={pendingPlay?.cards ?? []}
            pan={pan}
            ctrl={ctrl}
            onToggle={toggle}
            scale={handScale}
            reduceMotion={reduceMotion}
          />
          <View style={s.actions}>
            {room.status === 'playing' && !spectating && (
              <Pressable
                disabled={!canShow}
                accessibilityRole="button"
                accessibilityLabel={`Show hand${!myTurn ? ', available on your turn' : myPts <= room.show_limit ? `, ${myPts} points` : `, requires ${room.show_limit} points or fewer`}`}
                accessibilityState={{ disabled: !canShow }}
                onPress={() => { bump(); sounds.place(); void rpc('show_hand', {}) }}
                style={[s.show, !canShow && s.showDisabled]}
              >
                <Text style={[s.showText, !canShow && s.showTextDisabled]}>SHOW</Text>
                <Text style={[s.showSub, !canShow && s.showSubDisabled]}>{!myTurn ? 'Your turn' : myPts <= room.show_limit ? `${myPts} pts` : `≤${room.show_limit} pts`}</Text>
              </Pressable>
            )}
          </View>
        </View>

        {(room.status === 'finished' || room.status === 'ended') && (
          <ResultSheet
            room={room}
            players={players}
            scores={scores}
            me={me}
            busy={busy}
            error={toast}
            onContinue={() => { void rpc('set_next_round_choice', { p_choice: 'continue' }) }}
            onQuit={() => { void chooseQuit() }}
            onExitRoom={() => setConfirm('exit-room')}
            onNext={() => { void rpc('start_game', {}) }}
          />
        )}

        {confirm && (
          <View style={s.confirmBack}>
            <View style={s.confirmBox}>
              <Text style={s.confirmTitle}>{confirm === 'drop' ? 'Drop this round?' : 'Exit this room?'}</Text>
              <Text style={s.sub}>{confirm === 'drop'
                ? `You'll add ${dropPenalty} points (${meP?.has_played ? 'middle' : 'open'} drop) and sit out until the next round.`
                : room.status === 'playing'
                  ? 'You will return to the lobby without a score penalty. Your room membership will be removed after this round settles.'
                  : 'You will leave this room and return to the lobby.'}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Btn kind="ghost" label="Cancel" onPress={() => setConfirm(null)} style={{ flex: 1 }} />
                <Btn kind="danger" label={confirm === 'drop' ? 'Drop' : 'Exit room'} style={{ flex: 1 }}
                  onPress={() => { const c = confirm; setConfirm(null); if (c === 'drop') void rpc('drop_game', {}); else void leaveNow() }} />
              </View>
            </View>
          </View>
        )}
      </LinearGradient>
      <SideMenu me={me} visible={menu} onClose={() => setMenu(false)}
        table={{
          showDrop: room.status === 'playing' && !spectating,
          canDrop: myTurn,
          dropPenalty,
          onDrop: () => setConfirm('drop'),
          onExitRoom: () => setConfirm('exit-room'),
        }} />
    </View>
  )
}

function Zoned({ zRef, label, children, active, hot, dashed, pending = false, enabled, onPress }: {
  zRef: React.RefObject<any>; label: string; children: React.ReactNode; active: boolean; hot: boolean
  dashed?: boolean; pending?: boolean; enabled: boolean; onPress: () => void
}) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <Pressable
        onPress={enabled ? onPress : undefined}
        disabled={!enabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !enabled }}
      >
        <View ref={zRef} collapsable={false} style={[s.zone, active && enabled && s.zoneActive, hot && s.zoneHot, dashed && s.zoneDashed]}>
          {children}
          {pending ? (
            <View style={s.zonePending} pointerEvents="none">
              <ActivityIndicator size="small" color={colors.gold} />
            </View>
          ) : null}
        </View>
      </Pressable>
      <Text style={[s.zoneLabel, hot && { color: colors.gold }]}>{pending ? 'Sending…' : label}</Text>
    </View>
  )
}

function seatAnchor(index: number, count: number, screenWidth: number): ViewStyle {
  const seatWidth = screenWidth < 560 ? 92 : 116
  const topLeft = screenWidth < 560 ? '2%' : '12%'
  const topRight = screenWidth < 560 ? '2%' : '12%'
  const centered: ViewStyle = { left: '50%', transform: [{ translateX: -seatWidth / 2 }] }
  const leftSide: ViewStyle = { left: 0, top: '50%', transform: [{ translateY: -24 }] }
  const rightSide: ViewStyle = { right: 0, top: '50%', transform: [{ translateY: -24 }] }
  let position: ViewStyle
  if (count === 1) position = { ...centered, top: 0 }
  else if (count === 2) position = index === 0 ? { left: topLeft, top: 0 } : { right: topRight, top: 0 }
  else if (count === 3) {
    position = index === 0 ? leftSide : index === 1 ? { ...centered, top: 0 } : rightSide
  } else if (count === 4) {
    position = index === 0 ? { left: topLeft, top: 0 }
      : index === 1 ? { right: topRight, top: 0 }
      : index === 2 ? leftSide : rightSide
  } else {
    position = index === 0 ? { left: topLeft, top: 0 }
      : index === 1 ? { ...centered, top: 0 }
      : index === 2 ? { right: topRight, top: 0 }
        : index === 3 ? leftSide : rightSide
  }
  return { position: 'absolute', width: seatWidth, zIndex: 3, ...position }
}

function reactionSideForSeat(index: number, count: number): 'left' | 'right' {
  if (count === 2) return index === 1 ? 'left' : 'right'
  if (count === 3) return index === 2 ? 'left' : 'right'
  if (count === 4) return index === 1 || index === 3 ? 'left' : 'right'
  if (count >= 5) return index === 2 || index === 4 ? 'left' : 'right'
  return 'right'
}

function Seat({ p, room, score, turn, reaction, reactionSide }: {
  p: Player
  room: Room
  score: number
  turn: boolean
  reaction: string | null
  reactionSide: 'left' | 'right'
}) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  const dead = p.out || (room.status === 'playing' && p.dropped)
  const status = p.out ? 'OUT' : room.status === 'playing' && p.dropped ? 'DROPPED' : turn ? 'TURN' : ''
  const initial = p.name.trim().slice(0, 1).toUpperCase() || '?'
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${p.name}, ${score} points, ${p.card_count} ${p.card_count === 1 ? 'card' : 'cards'}${status ? `, ${status.toLowerCase()}` : ''}`}
      style={[s.seat, turn && s.seatTurn, dead && { opacity: 0.5 }]}
    >
      {reaction ? (
        <View style={[s.reactionBubble, reactionSide === 'left' ? s.reactionBubbleLeft : s.reactionBubbleRight]} pointerEvents="none">
          <Text style={s.reactionEmoji}>{reaction}</Text>
        </View>
      ) : null}
      <View style={[s.avatar, room.host === p.user_id && s.avatarHost]}>
        <Text style={s.avatarText}>{initial}</Text>
      </View>
      <View style={s.seatInfo}>
        <Text style={s.seatName} numberOfLines={1}>{p.name}{room.host === p.user_id ? ' 👑' : ''}</Text>
        <View style={s.seatMeta}>
          <Text style={s.seatScore}>{score}</Text>
          <Text style={s.seatCount}>{p.card_count} cards</Text>
        </View>
        {status ? <Text style={[s.seatTag, p.out ? s.seatTagOut : turn && s.seatTagTurn]}>{status}</Text> : null}
      </View>
      {turn && <View style={s.turnDot} />}
    </View>
  )
}

const makeStyles = (colors: ReturnType<typeof useAppColors>) => StyleSheet.create({
  fill: { flex: 1 },
  loadingScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: colors.bg },
  felt: { flex: 1, borderRadius: 22, overflow: 'visible' },
  loading: { color: colors.text, margin: 40 },
  syncError: { maxWidth: 180, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(248,113,113,0.12)' },
  syncErrorText: { color: colors.danger, fontSize: 10, textAlign: 'center' },
  sub: { color: colors.sub, fontSize: 13, textAlign: 'center' },
  bar: { position: 'relative', zIndex: 200, flexDirection: 'row', alignItems: 'center', gap: 6, height: 36 },
  reactionWrap: { position: 'relative', zIndex: 300, elevation: 30 },
  reactionButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(0,0,0,0.34)' },
  reactionButtonText: { fontSize: 17 },
  reactionPicker: { position: 'absolute', top: 38, right: 0, zIndex: 400, flexDirection: 'row', gap: 4, padding: 5, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelSolid, elevation: 40 },
  reactionOption: { width: 34, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)' },
  reactionOptionText: { fontSize: 19 },
  reactionDisabled: { opacity: 0.5 },
  burger: { width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  burgerText: { color: colors.text, fontSize: 18 },
  tableStage: { flex: 1, minHeight: 140, position: 'relative', overflow: 'visible', marginVertical: 4 },
  tableSurface: { position: 'absolute', left: '12%', right: '12%', top: 20, bottom: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: 'rgba(0,0,0,0.12)' },
  seatAnchor: { position: 'absolute' },
  seatReaction: { zIndex: 40, elevation: 12 },
  meReaction: { zIndex: 40, elevation: 12 },
  seat: { position: 'relative', width: '100%', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 7, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelSolid },
  seatTurn: { borderColor: colors.gold, backgroundColor: colors.panelRaised },
  avatar: { width: 27, height: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceOverlay },
  avatarHost: { backgroundColor: colors.accentSoft },
  avatarText: { color: colors.text, fontSize: 11, fontWeight: '900' },
  seatInfo: { flex: 1, minWidth: 0, gap: 1 },
  seatName: { color: colors.text, fontWeight: '800', fontSize: 10, flexShrink: 1 },
  seatMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3 },
  seatCount: { color: colors.sub, fontSize: 8, fontWeight: '700' },
  seatScore: { color: colors.gold, fontWeight: '900', fontSize: 15 },
  seatTag: { color: colors.sub, fontSize: 7, fontWeight: '900', letterSpacing: 0.6 },
  seatTagOut: { color: colors.danger },
  seatTagTurn: { color: colors.gold },
  turnDot: { position: 'absolute', top: 5, right: 5, width: 5, height: 5, borderRadius: 3, backgroundColor: colors.gold },
  reactionBubble: { position: 'absolute', top: '50%', zIndex: 50, minWidth: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 15, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.panelSolid, elevation: 16 },
  reactionBubbleLeft: { left: -20, transform: [{ translateY: -15 }] },
  reactionBubbleRight: { right: -20, transform: [{ translateY: -15 }] },
  reactionEmoji: { fontSize: 19 },
  myReactionBubble: { position: 'absolute', top: '50%', right: -30, zIndex: 50, width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.panelSolid, elevation: 16, transform: [{ translateY: -16 }] },
  centerPanel: { position: 'absolute', top: 56, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: 5, zIndex: 2 },
  center: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  jokerRank: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.panelSolid },
  jokerRankLabel: { color: colors.sub, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  jokerRankValue: { color: colors.gold, fontSize: 11, fontWeight: '900' },
  zone: { padding: 6, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  zonePending: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: 'rgba(5,24,16,0.78)' },
  zoneActive: { borderColor: colors.accentLine, backgroundColor: colors.accentSoft },
  zoneHot: { borderColor: colors.gold, backgroundColor: colors.accentSoft, transform: [{ scale: 1.06 }] },
  zoneDashed: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.3)' },
  zoneLabel: { color: '#d1e2d8', fontSize: 11, fontWeight: '700' },
  lobby: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 100 },
  lobbyTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  roomCode: { color: colors.gold, fontWeight: '900', fontSize: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  statusSlot: { flex: 1, alignItems: 'center' },
  toastWrap: { position: 'absolute', left: 0, right: 0, top: '46%', alignItems: 'center', zIndex: 60 },
  turnBanner: { backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 4, shadowColor: colors.gold, shadowOpacity: 0.8, shadowRadius: 8, elevation: 6 },
  turnText: { color: colors.accentInk, fontWeight: '900', letterSpacing: 1.5, fontSize: 12 },
  waitBanner: { backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 5 },
  waitText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  toast: { backgroundColor: '#7f1d1d', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 6, maxWidth: 420 },
  toastText: { color: '#fff', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  mine: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  me: { position: 'relative', width: 96, paddingBottom: 12, gap: 2 },
  meName: { color: colors.text, fontWeight: '800', fontSize: 13 },
  meScore: { color: colors.gold, fontWeight: '900', fontSize: 22 },
  mePts: { color: colors.sub, fontSize: 11 },
  actions: { width: 78, alignItems: 'center', paddingBottom: 14 },
  show: { minWidth: 72, minHeight: 56, backgroundColor: colors.gold, borderRadius: 18, paddingHorizontal: 8, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', shadowColor: colors.gold, shadowOpacity: 0.9, shadowRadius: 10, elevation: 10 },
  showDisabled: { backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentLine, shadowOpacity: 0, elevation: 0 },
  showText: { color: colors.accentInk, fontWeight: '900', fontSize: 14, letterSpacing: 1 },
  showSub: { color: colors.accentInk, fontSize: 10, fontWeight: '700' },
  showTextDisabled: { color: colors.gold },
  showSubDisabled: { color: colors.sub },
  confirmBack: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center', zIndex: 300 },
  confirmBox: { width: 340, backgroundColor: colors.panelSolid, borderRadius: 18, padding: 18, gap: 12, borderWidth: 1, borderColor: colors.line },
  confirmTitle: { color: colors.text, fontWeight: '900', fontSize: 18, textAlign: 'center' },
})
