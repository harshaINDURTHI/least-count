import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { AudioSession, LiveKitRoom, registerGlobals, useConnectionState, useLocalParticipant } from '@livekit/react-native'
import { ConnectionState } from 'livekit-client'
import { supabase } from '../lib/supabase'
import { useAppColors } from '../lib/themes'

registerGlobals()

type Props = {
  roomId: string
  disabled?: boolean
  onError: (message: string) => void
}

type VoiceToken = {
  serverUrl: string
  token: string
}

export default function RoomVoice({ roomId, disabled = false, onError }: Props) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  const [sessionReady, setSessionReady] = useState(false)
  const [sessionError, setSessionError] = useState('')
  const [credentials, setCredentials] = useState<VoiceToken | null>(null)
  const [voiceError, setVoiceError] = useState('')
  const [retry, setRetry] = useState(0)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const reportError = useCallback((message: string) => onErrorRef.current(message), [])
  const handleConnected = useCallback(() => setVoiceError(''), [])
  const handleLiveKitError = useCallback((error: Error) => {
    setVoiceError(error.message)
    reportError(`Voice chat error: ${error.message}`)
  }, [reportError])

  useEffect(() => {
    if (disabled) return
    let active = true
    void AudioSession.startAudioSession().then(() => {
      if (active) setSessionReady(true)
    }).catch(error => {
      const message = error instanceof Error ? error.message : 'Unable to start the voice audio session.'
      if (active) setSessionError(message)
      reportError(message)
    })
    return () => {
      active = false
      void AudioSession.stopAudioSession().catch(error => {
        console.warn('Unable to stop the voice audio session', error)
      })
    }
  }, [disabled, reportError])

  useEffect(() => {
    if (disabled) return
    let active = true
    setCredentials(null)
    setVoiceError('')
    void (async () => {
      const { data, error } = await supabase.functions.invoke<VoiceToken>('livekit-token', {
        body: { roomId },
      })
      if (error) {
        if (active) {
          setVoiceError(error.message)
          reportError(`Voice chat could not start: ${error.message}`)
        }
        return
      }
      if (!data || typeof data.serverUrl !== 'string' || typeof data.token !== 'string') {
        if (active) {
          const message = 'Voice chat returned an invalid session. Please retry.'
          setVoiceError(message)
          reportError(message)
        }
        return
      }
      if (active) setCredentials(data)
    })().catch(error => {
      const message = error instanceof Error ? error.message : 'Voice chat could not connect.'
      if (active) {
        setVoiceError(message)
        reportError(message)
      }
    })
    return () => { active = false }
  }, [disabled, roomId, retry, reportError])

  if (disabled) return null

  if (!credentials || !sessionReady) {
    const error = voiceError || sessionError
    return (
      <View style={s.control}>
        <Text style={[s.label, error && s.error]} numberOfLines={1}>
          {error ? 'VOICE OFF' : 'JOINING VOICE'}
        </Text>
        {error ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry voice chat connection"
            onPress={() => { setVoiceError(''); setSessionError(''); setRetry(value => value + 1) }}
            style={s.retry}
          >
            <Text style={s.retryText}>Retry</Text>
          </Pressable>
        ) : null}
      </View>
    )
  }

  return (
    <LiveKitRoom
      key={`${roomId}:${retry}`}
      serverUrl={credentials.serverUrl}
      token={credentials.token}
      connect={sessionReady}
      audio
      video={false}
      onConnected={handleConnected}
      onError={handleLiveKitError}
    >
      <VoiceControls
        error={voiceError}
        onError={message => { setVoiceError(message); reportError(message) }}
        onRetry={() => { setCredentials(null); setRetry(value => value + 1) }}
      />
    </LiveKitRoom>
  )
}

function VoiceControls({ error, onError, onRetry }: { error: string; onError: (message: string) => void; onRetry: () => void }) {
  const colors = useAppColors()
  const s = useMemo(() => makeStyles(colors), [colors])
  const connectionState = useConnectionState()
  const { localParticipant, isMicrophoneEnabled, lastMicrophoneError } = useLocalParticipant()
  const [busy, setBusy] = useState(false)
  const connected = connectionState === ConnectionState.Connected
  const micError = lastMicrophoneError ? 'Microphone access is needed for voice chat.' : ''
  const label = error || micError
    ? 'VOICE ISSUE'
    : !connected
      ? connectionState === ConnectionState.Reconnecting ? 'RECONNECTING' : 'JOINING VOICE'
      : isMicrophoneEnabled ? 'MIC ON' : 'MUTED'

  const toggleMicrophone = async () => {
    if (!connected || busy) return
    setBusy(true)
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Unable to change microphone state.'
      onError(`Microphone problem: ${message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={s.control}>
      <Text style={[s.label, (error || micError) && s.error]} numberOfLines={1}>{label}</Text>
      {error || micError ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Retry voice chat connection" onPress={onRetry} style={s.retry}>
          <Text style={s.retryText}>Retry</Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone'}
        accessibilityState={{ disabled: !connected || busy, selected: isMicrophoneEnabled }}
        disabled={!connected || busy}
        onPress={() => void toggleMicrophone()}
        style={[s.micButton, isMicrophoneEnabled && s.micButtonOn, (!connected || busy) && s.disabled]}
      >
        <Text style={s.micIcon}>{isMicrophoneEnabled ? '🎙' : '🔇'}</Text>
      </Pressable>
    </View>
  )
}

const makeStyles = (colors: ReturnType<typeof useAppColors>) => StyleSheet.create({
  control: { height: 32, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 8, paddingRight: 3, borderRadius: 999, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.panelSolid, maxWidth: 142 },
  label: { flexShrink: 1, color: colors.text, fontSize: 8, fontWeight: '900', letterSpacing: 0.35 },
  error: { color: colors.danger },
  retry: { paddingHorizontal: 4, paddingVertical: 3 },
  retryText: { color: colors.gold, fontSize: 8, fontWeight: '900' },
  micButton: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.surfaceOverlay },
  micButtonOn: { backgroundColor: 'rgba(74,222,128,0.2)' },
  micIcon: { fontSize: 12 },
  disabled: { opacity: 0.45 },
})
