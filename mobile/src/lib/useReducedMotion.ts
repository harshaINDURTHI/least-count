import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

export default function useReducedMotion() {
  const [reduceMotion, setReduceMotion] = useState(false)

  useEffect(() => {
    let active = true
    AccessibilityInfo.isReduceMotionEnabled()
      .then(enabled => { if (active) setReduceMotion(enabled) })
      .catch(error => console.warn('Unable to read motion preference', error))
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
    return () => {
      active = false
      subscription.remove()
    }
  }, [])

  return reduceMotion
}
