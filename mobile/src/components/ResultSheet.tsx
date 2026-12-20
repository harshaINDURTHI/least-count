import React, { useEffect, useMemo, useRef } from 'react'
import { Animated, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type TextStyle } from 'react-native'
import { rank } from '../lib/cards'
import { useAppColors } from '../lib/themes'
import type { Player, Room } from '../lib/types'
import useReducedMotion from '../lib/useReducedMotion'
import PlayingCard from './PlayingCard'
import { Btn } from './ui'

type Props = {
  room: Room; players: Player[]; scores: Record<string, number>; me: string
  onContinue: () => void; onQuit: () => void; onExitRoom: () => void
  onNext: () => void; busy: boolean; error?: string
}

function Reveal({ i, children, reduceMotion }: { i: number; children: React.ReactNode; reduceMotion: boolean }) {
  const v = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduceMotion) {
      v.setValue(1)
      return
    }
    const animation = Animated.timing(v, { toValue: 1, duration: 300, delay: 90 * i, useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [v, i, reduceMotion])
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>{children}</Animated.View>
}

export default function ResultSheet({ room, players, scores, me, onContinue, onQuit, onExitRoom, onNext, busy, error }: Props) {
  const colors = useAppColors()
  const reduceMotion = useReducedMotion()
  const { width } = useWindowDimensions()
  const compact = width < 720
  const s = useMemo(() => makeStyles(colors), [colors])
  const r = room.result
  if (!r) return null
  const name = (id: string) => players.find(p => p.user_id === id)?.name
    ?? r.left_players?.find(p => p.user_id === id)?.name
    ?? '?'
  const names = (ids: string[]) => ids.map(name).join(' & ')
  const over = !!r.game_over
  const iAmHost = room.host === me
  const myPlayer = players.find(p => p.user_id === me)
  const myReady = myPlayer?.next_round_ready ?? false
  const activePlayers = players.filter(p => !p.out)
  const votePlayers = over ? players : activePlayers
  const readyCount = votePlayers.filter(p => p.next_round_ready).length
  const allReady = votePlayers.length > 0 && readyCount === votePlayers.length
  const enoughPlayers = activePlayers.length >= 2
  const canChoose = over || !myPlayer?.out
  const canStart = allReady && enoughPlayers

  let title = ''; let sub = ''; let tone = colors.gold
  if (over) {
    const w = r.game_winners ?? []
    title = `🏆 ${names(w)} ${w.length > 1 ? 'win' : 'wins'} the game`
    if ((r.pot ?? 0) > 0) {
      const net = w.includes(me) ? (r.share ?? 0) - room.bet : -room.bet
      sub = `Pot ${r.pot} coins · ${w.includes(me) ? `you won ${net >= 0 ? '+' : ''}${net}` : `you lost ${room.bet}`} coins`
      tone = net >= 0 ? colors.good : colors.danger
    }
  } else if (r.winners.length) {
    title = `${names(r.winners)} won the round`
    sub = r.caller ? `${name(r.caller)} called show` : 'Everyone else dropped'
  } else {
    title = `It's a tie`
    sub = `${names(r.tied)} get ${room.tie_value} point${room.tie_value === 1 ? '' : 's'} each`
  }

  return (
    <View style={s.backdrop}>
      <View style={[s.sheet, compact && s.sheetCompact]}>
        <View style={[s.left, compact && s.leftCompact]}>
          <Text style={s.round}>ROUND {room.round}</Text>
          <Text style={[s.title, over && { color: colors.gold }]}>{title}</Text>
          {sub ? <Text style={[s.sub, over && { color: tone }]}>{sub}</Text> : null}
          <View style={{ flex: 1 }} />
          <Text style={s.readiness} accessibilityLiveRegion="polite">
            {over
              ? `${readyCount} of ${players.length} players chose whether to join or spectate`
              : `${readyCount} of ${activePlayers.length} active players ready`}
          </Text>
          {error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null}
          {canChoose ? (
            <View style={s.choiceRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={over && myPlayer?.out ? 'Join the next game' : myReady ? 'You chose to continue' : 'Continue to the next round'}
                accessibilityState={{ disabled: busy || (myReady && !myPlayer?.out), selected: myReady && !myPlayer?.out }}
                disabled={busy || (myReady && !myPlayer?.out)}
                onPress={onContinue}
                style={[s.choiceButton, s.continueButton, myReady && !myPlayer?.out && s.choiceSelected, busy && s.choiceDisabled]}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit style={[s.choiceText, myReady && !myPlayer?.out ? s.readyChoiceText : s.continueText]}>
                  {over && myPlayer?.out ? 'Join game' : myReady ? 'Continuing' : 'Continue'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Quit and spectate without a score penalty"
                accessibilityState={{ disabled: busy || (myReady && !!myPlayer?.out), selected: !!myPlayer?.out }}
                disabled={busy || (myReady && !!myPlayer?.out)}
                onPress={onQuit}
                style={[s.choiceButton, s.quitButton, myPlayer?.out && s.choiceSelected, busy && s.choiceDisabled]}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit style={s.choiceText}>Quit</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={s.wait}>You’re spectating the rest of this game.</Text>
          )}
          {canChoose && <Text style={s.hint}>Quit keeps you here as a no-penalty spectator. Exit room returns to the lobby.</Text>}
          <Btn kind="ghost" disabled={busy} label="Exit room" onPress={onExitRoom} />
          {!enoughPlayers
            ? <Text style={s.wait}>At least two players must remain to continue.</Text>
            : iAmHost
              ? <Btn kind="gold" disabled={busy || !canStart} label={over ? 'Start a new game' : 'Deal next round'} onPress={onNext} />
              : <Text style={s.wait}>{allReady ? 'Waiting for the host to deal…' : over ? 'Everyone must choose to join or spectate.' : 'Active players must choose Continue or Quit.'}</Text>}
          {over && iAmHost && room.bet > 0 && <Text style={s.hint}>A new game stakes {room.bet} coins from each player.</Text>}
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
          {players.map((p, i) => {
            const cards = r.hands[p.user_id] ?? []
            const added = r.added[p.user_id] ?? 0
            const won = r.winners.includes(p.user_id), tied = r.tied.includes(p.user_id)
            const dropped = r.dropped.includes(p.user_id)
            const newlyOut = (r.eliminated ?? []).includes(p.user_id)
            const played = p.in_round || !!r.hands[p.user_id]
            const score = scores[p.user_id] ?? 0
            return (
              <Reveal key={p.user_id} i={i} reduceMotion={reduceMotion}>
                <View style={[s.row, won && s.rowWin, tied && s.rowTie, p.user_id === me && s.rowMe]}>
                  <View style={{ width: compact ? 76 : 98 }}>
                    <Text style={s.pname} numberOfLines={1}>{p.name}{p.user_id === me ? ' (you)' : ''}</Text>
                    <View style={s.tags}>
                      {won && <Tag t="WINNER" c={colors.good} style={s.tag} />}{tied && <Tag t="TIE" c={colors.gold} style={s.tag} />}
                      {r.caller === p.user_id && <Tag t="SHOW" c="#93c5fd" style={s.tag} />}
                      {dropped && <Tag t="DROPPED" c={colors.sub} style={s.tag} />}{newlyOut && <Tag t="OUT" c={colors.danger} style={s.tag} />}
                      {p.out
                        ? <Tag t="SPECTATING" c={colors.sub} style={s.tag} />
                        : p.next_round_ready
                          ? <Tag t="CONTINUE" c={colors.good} style={s.tag} />
                          : <Tag t="CHOOSE" c={colors.sub} style={s.tag} />}
                    </View>
                  </View>
                  <View style={s.cards}>
                    {!played ? <Text style={s.sub}>sitting out</Text>
                      : dropped ? <Text style={s.sub}>left the round</Text>
                      : cards.map((c, k) => <PlayingCard key={k} c={c} scale={compact ? 0.38 : 0.45} zero={rank(c) === room.joker} style={{ marginLeft: k ? -12 : 0 }} />)}
                  </View>
                  <View style={{ width: compact ? 44 : 54, alignItems: 'center' }}>
                    {played && !dropped && <Text style={s.hand}>{r.totals[p.user_id] ?? 0} pts</Text>}
                    {played && <Text style={[s.added, { color: added === 0 ? colors.good : added <= room.tie_value ? colors.gold : colors.danger }]}>{added === 0 ? '0' : `+${added}`}</Text>}
                  </View>
                  <View style={{ width: compact ? 72 : 92 }}>
                    <Text style={s.total}>{score}</Text>
                  </View>
                </View>
              </Reveal>
            )
          })}
        </ScrollView>
      </View>
    </View>
  )
}

const Tag = ({ t, c, style }: { t: string; c: string; style: TextStyle }) => <Text style={[style, { color: c, borderColor: c }]}>{t}</Text>

const makeStyles = (colors: ReturnType<typeof useAppColors>) => StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.72)', zIndex: 200, padding: 14, justifyContent: 'center' },
  sheet: { flexDirection: 'row', gap: 16, backgroundColor: colors.panelSolid, borderRadius: 20, borderWidth: 1, borderColor: colors.line, padding: 16, maxHeight: '100%' },
  sheetCompact: { gap: 8, padding: 10 },
  left: { width: 190 },
  leftCompact: { width: 142 },
  round: { color: colors.sub, letterSpacing: 2, fontSize: 11, fontWeight: '800' },
  title: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 4, lineHeight: 27 },
  sub: { color: colors.sub, marginTop: 6, fontSize: 12 },
  wait: { color: colors.sub, textAlign: 'center' },
  readiness: { color: colors.text, fontSize: 11, fontWeight: '800', textAlign: 'center', marginBottom: 6 },
  error: { color: colors.danger, fontSize: 11, textAlign: 'center', marginBottom: 6 },
  choiceRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  choiceButton: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, paddingHorizontal: 5, paddingVertical: 6 },
  continueButton: { borderColor: colors.gold, backgroundColor: colors.gold },
  quitButton: { borderColor: colors.danger, backgroundColor: 'rgba(248,113,113,0.12)' },
  choiceSelected: { borderColor: colors.good, backgroundColor: 'rgba(74,222,128,0.18)' },
  choiceDisabled: { opacity: 0.55 },
  choiceText: { color: colors.text, fontSize: 11, fontWeight: '900' },
  continueText: { color: colors.accentInk },
  readyChoiceText: { color: colors.good },
  hint: { color: colors.sub, fontSize: 11, textAlign: 'center', marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surfaceOverlay, borderRadius: 14, padding: 8, borderWidth: 1, borderColor: 'transparent' },
  rowWin: { borderColor: colors.good, backgroundColor: 'rgba(74,222,128,0.1)' },
  rowTie: { borderColor: colors.gold, backgroundColor: colors.accentSoft },
  rowMe: { borderStyle: 'dashed' },
  pname: { color: colors.text, fontWeight: '800', fontSize: 13 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 3, marginTop: 3 },
  tag: { fontSize: 8, fontWeight: '900', borderWidth: 1, borderRadius: 4, paddingHorizontal: 3, paddingVertical: 1 },
  cards: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  hand: { color: colors.sub, fontSize: 11 },
  added: { fontSize: 20, fontWeight: '900' },
  total: { color: colors.text, fontWeight: '900', fontSize: 15 },
})
