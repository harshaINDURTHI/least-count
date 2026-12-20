import { useCallback, useEffect } from 'react'
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, type AudioPlayer } from 'expo-audio'
import * as Haptics from 'expo-haptics'

const safe = (fn: () => Promise<void>) => { try { fn().catch(() => {}) } catch { /* haptics unsupported */ } }
export const tick = () => safe(() => Haptics.selectionAsync())
export const bump = () => safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium))
export const alertTurn = () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
export const warn = () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning))

export function useGameSounds(enabled: boolean) {
  const selectPlayer = useAudioPlayer(enabled ? require('../../assets/sounds/select.wav') : null)
  const placePlayer = useAudioPlayer(enabled ? require('../../assets/sounds/place.wav') : null)
  const turnPlayer = useAudioPlayer(enabled ? require('../../assets/sounds/turn.wav') : null)
  const resultPlayer = useAudioPlayer(enabled ? require('../../assets/sounds/result.wav') : null)
  const errorPlayer = useAudioPlayer(enabled ? require('../../assets/sounds/error.wav') : null)
  const selectStatus = useAudioPlayerStatus(selectPlayer)
  const placeStatus = useAudioPlayerStatus(placePlayer)
  const turnStatus = useAudioPlayerStatus(turnPlayer)
  const resultStatus = useAudioPlayerStatus(resultPlayer)
  const errorStatus = useAudioPlayerStatus(errorPlayer)

  useEffect(() => {
    if (!enabled) {
      selectPlayer.pause()
      placePlayer.pause()
      turnPlayer.pause()
      resultPlayer.pause()
      errorPlayer.pause()
      return
    }
    setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' })
      .catch(error => console.warn('Unable to configure game audio', error))
  }, [enabled, selectPlayer, placePlayer, turnPlayer, resultPlayer, errorPlayer])

  const play = useCallback((player: AudioPlayer, loaded: boolean) => {
    if (!enabled || !loaded) return
    player.seekTo(0)
      .then(() => player.play())
      .catch(error => console.warn('Unable to play game sound', error))
  }, [enabled])
  const select = useCallback(() => play(selectPlayer, selectStatus.isLoaded), [play, selectPlayer, selectStatus.isLoaded])
  const place = useCallback(() => play(placePlayer, placeStatus.isLoaded), [play, placePlayer, placeStatus.isLoaded])
  const turn = useCallback(() => play(turnPlayer, turnStatus.isLoaded), [play, turnPlayer, turnStatus.isLoaded])
  const result = useCallback(() => play(resultPlayer, resultStatus.isLoaded), [play, resultPlayer, resultStatus.isLoaded])
  const error = useCallback(() => play(errorPlayer, errorStatus.isLoaded), [play, errorPlayer, errorStatus.isLoaded])

  return { select, place, turn, result, error }
}
