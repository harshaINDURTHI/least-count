import React, { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useAppColors } from '../lib/themes'

type Props = {
  roomId: string
  disabled?: boolean
  onError: (message: string) => void
}

export default function RoomVoice({ disabled = false }: Props) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  if (disabled) return null
  return (
    <View style={s.control} accessibilityRole="text" accessibilityLabel="Voice chat is available in the installed mobile app">
      <Text style={s.label}>VOICE · MOBILE</Text>
    </View>
  )
}

const makeStyles = (colors: ReturnType<typeof useAppColors>) => StyleSheet.create({
  control: { height: 32, justifyContent: 'center', paddingHorizontal: 9, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelSolid },
  label: { color: colors.text, fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
})
