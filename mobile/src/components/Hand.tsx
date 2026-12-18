import React, { MutableRefObject, useRef } from 'react'
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native'
import { rank } from '../lib/cards'
import PlayingCard, { CARD_H, CARD_W } from './PlayingCard'

export type DragCtrl = {
  start: (index: number) => void
  move: (x: number, y: number) => void
  end: (index: number, x: number, y: number) => void
  cancel: () => void
}
type Props = {
  cards: string[]; joker: string | null; selected: number[]; enabled: boolean; width: number
  dragGroup: number[]; pan: Animated.ValueXY; ctrl: DragCtrl; onToggle: (i: number) => void
}
export const HAND_H = CARD_H + 44

export default function Hand({ cards, joker, selected, enabled, width, dragGroup, pan, ctrl, onToggle }: Props) {
  const n = cards.length
  const step = n > 1 ? Math.min(CARD_W * 0.78, (width - CARD_W - 16) / (n - 1)) : 0
  const span = CARD_W + step * (n - 1)
  const left0 = (width - span) / 2
  return (
    <View style={{ width, height: HAND_H, zIndex: 30 }}>
      {cards.map((c, i) => {
        const mid = (n - 1) / 2
        return (
          <HandCard
            key={i + c}
            card={c} index={i} zero={rank(c) === joker}
            left={left0 + i * step}
            angle={(i - mid) * 2.4}
            drop={Math.pow(Math.abs(i - mid), 2) * 0.9}
            selected={selected.includes(i)}
            moving={dragGroup.includes(i)}
            enabled={enabled} pan={pan} ctrl={ctrl}
            onToggle={() => onToggle(i)}
          />
        )
      })}
    </View>
  )
}

type CardProps = {
  card: string; index: number; zero: boolean; left: number; angle: number; drop: number
  selected: boolean; moving: boolean; enabled: boolean; pan: Animated.ValueXY; ctrl: DragCtrl; onToggle: () => void
}
function HandCard(p: CardProps) {
  const latest = useRef(p) as MutableRefObject<CardProps>
  latest.current = p
  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => latest.current.enabled && (Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.current.ctrl.start(latest.current.index),
      onPanResponderMove: (_, g) => { latest.current.pan.setValue({ x: g.dx, y: g.dy }); latest.current.ctrl.move(g.moveX, g.moveY) },
      onPanResponderRelease: (_, g) => latest.current.ctrl.end(latest.current.index, g.moveX, g.moveY),
      onPanResponderTerminate: () => latest.current.ctrl.cancel(),
    }),
  ).current

  const baseY = 30 + p.drop - (p.selected ? 22 : 0)
  return (
    <Animated.View
      {...responder.panHandlers}
      style={[
        st.slot,
        { left: p.left, zIndex: p.moving ? 100 : p.index, elevation: p.moving ? 20 : p.index },
        {
          transform: [
            { translateX: p.moving ? p.pan.x : 0 },
            { translateY: p.moving ? Animated.add(p.pan.y, baseY) : baseY },
            { rotate: `${p.moving ? 0 : p.angle}deg` },
            { scale: p.moving ? 1.08 : 1 },
          ],
        },
      ]}>
      <Pressable onPress={p.enabled ? p.onToggle : undefined}>
        <PlayingCard c={p.card} zero={p.zero} selected={p.selected} />
      </Pressable>
    </Animated.View>
  )
}

const st = StyleSheet.create({ slot: { position: 'absolute', top: 0, width: CARD_W, height: CARD_H } })
