import React, { MutableRefObject, useEffect, useRef } from 'react'
import { Animated, PanResponder, Pressable, View } from 'react-native'
import { rank, suit } from '../lib/cards'
import PlayingCard, { CARD_H, CARD_W } from './PlayingCard'

export type DragCtrl = {
  start: (index: number) => void
  move: (x: number, y: number) => void
  end: (index: number, x: number, y: number) => void
  cancel: () => void
}
type Props = {
  cards: string[]; joker: string | null; selected: number[]; enabled: boolean; width: number
  dragGroup: number[]; pendingCards: number[]; pan: Animated.ValueXY; ctrl: DragCtrl; onToggle: (i: number) => void
  scale?: number; reduceMotion: boolean
}
export const HAND_H = CARD_H + 44

export default function Hand({ cards, joker, selected, enabled, width, dragGroup, pendingCards, pan, ctrl, onToggle, scale = 1, reduceMotion }: Props) {
  const n = cards.length
  const cardWidth = CARD_W * scale
  const step = n > 1 ? Math.min(cardWidth * 0.78, (width - cardWidth - 16) / (n - 1)) : 0
  const span = cardWidth + step * (n - 1)
  const left0 = (width - span) / 2
  const pendingSet = new Set(pendingCards)
  const visibleIndexes = cards.map((_, i) => i).filter(i => !pendingSet.has(i))
  const visibleStep = visibleIndexes.length > 1
    ? Math.min(cardWidth * 0.78, (width - cardWidth - 16) / (visibleIndexes.length - 1))
    : 0
  const visibleSpan = visibleIndexes.length ? cardWidth + visibleStep * (visibleIndexes.length - 1) : 0
  const visibleLeft = (width - visibleSpan) / 2
  const visiblePositions = new Map(visibleIndexes.map((index, order) => [
    index,
    visibleLeft + order * visibleStep - (left0 + index * step),
  ]))
  const visibleOrder = new Map(visibleIndexes.map((index, order) => [index, order]))
  const selectedIndexes = selected.filter(i => Number.isInteger(i) && i >= 0 && i < n).sort((a, b) => a - b)
  const selectedStep = Math.min(cardWidth * 0.34, 22 * scale)
  const selectedSpan = selectedIndexes.length
    ? cardWidth + selectedStep * (selectedIndexes.length - 1)
    : 0
  const selectedCenter = selectedIndexes.length
    ? selectedIndexes.reduce((sum, i) => sum + left0 + i * step + cardWidth / 2, 0) / selectedIndexes.length
    : 0
  const selectedLeft = selectedCenter - selectedSpan / 2
  const selectedOffsets = new Map(selectedIndexes.map((index, order) => [
    index,
    selectedLeft + order * selectedStep - (left0 + index * step),
  ]))
  return (
    <View style={{ width, height: HAND_H * scale, zIndex: 30 }}>
      {cards.map((c, i) => {
        const pending = pendingSet.has(i)
        const visualIndex = pending ? i : visibleOrder.get(i) ?? i
        const visualCount = pending ? n : visibleIndexes.length
        const mid = (visualCount - 1) / 2
        return (
          <HandCard
            key={c}
            card={c} index={i} zero={rank(c) === joker}
            left={left0 + i * step}
            layoutOffset={pending ? 0 : visiblePositions.get(i) ?? 0}
            selectionOffset={selectedOffsets.get(i) ?? 0}
            angle={(visualIndex - mid) * 2.4}
            drop={Math.pow(Math.abs(visualIndex - mid), 2) * 0.9 * scale}
            selected={selected.includes(i)}
            pending={pending}
            moving={dragGroup.includes(i)}
            enabled={enabled} pan={pan} ctrl={ctrl} scale={scale} reduceMotion={reduceMotion}
            onToggle={() => onToggle(i)}
          />
        )
      })}
    </View>
  )
}

type CardProps = {
  card: string; index: number; zero: boolean; left: number; layoutOffset: number; selectionOffset: number; angle: number; drop: number
  selected: boolean; pending: boolean; moving: boolean; enabled: boolean; pan: Animated.ValueXY; ctrl: DragCtrl
  onToggle: () => void; scale: number; reduceMotion: boolean
}
function HandCard(p: CardProps) {
  const latest = useRef(p) as MutableRefObject<CardProps>
  latest.current = p
  const entrance = useRef(new Animated.Value(0)).current
  const selection = useRef(new Animated.Value(p.selected ? 1 : 0)).current
  const layoutShift = useRef(new Animated.Value(p.layoutOffset)).current
  const groupOffset = useRef(new Animated.Value(p.selected ? p.selectionOffset : 0)).current
  const pendingFade = useRef(new Animated.Value(p.pending ? 0 : 1)).current
  const suitName = suit(p.card) === 'H' ? 'hearts'
    : suit(p.card) === 'D' ? 'diamonds'
      : suit(p.card) === 'C' ? 'clubs' : 'spades'
  useEffect(() => {
    if (p.reduceMotion) {
      entrance.setValue(1)
      return
    }
    const animation = Animated.sequence([
      Animated.delay(p.index * 24),
      Animated.spring(entrance, { toValue: 1, damping: 14, stiffness: 150, useNativeDriver: true }),
    ])
    animation.start()
    return () => animation.stop()
  }, [entrance, p.index, p.reduceMotion])
  useEffect(() => {
    if (p.reduceMotion) {
      selection.setValue(p.selected ? 1 : 0)
      return
    }
    const animation = Animated.spring(selection, {
      toValue: p.selected ? 1 : 0,
      damping: 14,
      stiffness: 180,
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [p.reduceMotion, p.selected, selection])
  useEffect(() => {
    if (p.reduceMotion) {
      layoutShift.setValue(p.layoutOffset)
      return
    }
    const animation = Animated.spring(layoutShift, {
      toValue: p.layoutOffset,
      damping: 17,
      stiffness: 190,
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [layoutShift, p.layoutOffset, p.reduceMotion])
  useEffect(() => {
    const toValue = p.selected ? p.selectionOffset : 0
    if (p.reduceMotion) {
      groupOffset.setValue(toValue)
      return
    }
    const animation = Animated.spring(groupOffset, {
      toValue,
      damping: 16,
      stiffness: 190,
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [groupOffset, p.reduceMotion, p.selected, p.selectionOffset])
  useEffect(() => {
    if (p.reduceMotion) {
      pendingFade.setValue(p.pending ? 0 : 1)
      return
    }
    const animation = Animated.timing(pendingFade, {
      toValue: p.pending ? 0 : 1,
      duration: 150,
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [p.pending, p.reduceMotion, pendingFade])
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

  const baseY = 30 * p.scale + p.drop
  const enterY = entrance.interpolate({ inputRange: [0, 1], outputRange: [18 * p.scale, 0] })
  const lift = selection.interpolate({ inputRange: [0, 1], outputRange: [0, 22 * p.scale] })
  const translateY = Animated.add(Animated.subtract(enterY, lift), baseY)
  const animatedY = p.moving ? Animated.add(translateY, p.pan.y) : translateY
  const enterScale = entrance.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] })
  const selectedScale = selection.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] })
  return (
    <Animated.View
      {...responder.panHandlers}
      style={[
        { position: 'absolute', top: 0, width: CARD_W * p.scale, height: CARD_H * p.scale },
        { left: p.left, zIndex: p.moving ? 100 : p.selected ? 60 : p.index, elevation: p.moving ? 20 : p.selected ? 10 : p.index },
        { opacity: Animated.multiply(entrance, pendingFade) },
        {
          transform: [
            { translateX: Animated.add(Animated.add(p.moving ? p.pan.x : 0, groupOffset), layoutShift) },
            { translateY: animatedY },
            { rotate: `${p.moving ? 0 : p.angle}deg` },
            { scale: p.moving ? 1.08 : Animated.multiply(enterScale, selectedScale) },
          ],
        },
      ]}>
      <Pressable
        onPress={p.enabled ? p.onToggle : undefined}
        disabled={!p.enabled}
        accessibilityRole="button"
        accessibilityLabel={`${rank(p.card)} of ${suitName}${p.zero ? ', joker, worth zero points' : ''}`}
        accessibilityHint="Select or deselect this card"
        accessibilityState={{ disabled: !p.enabled, selected: p.selected }}
        hitSlop={4}
      >
        <PlayingCard c={p.card} zero={p.zero} jokerLabel={p.zero} selected={p.selected} scale={p.scale} />
      </Pressable>
    </Animated.View>
  )
}
