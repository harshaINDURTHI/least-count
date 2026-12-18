import * as Haptics from 'expo-haptics'

const safe = (fn: () => Promise<void>) => { try { fn().catch(() => {}) } catch { /* haptics unsupported */ } }
export const tick = () => safe(() => Haptics.selectionAsync())
export const bump = () => safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium))
export const alertTurn = () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
export const warn = () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning))
