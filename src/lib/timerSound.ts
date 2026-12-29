/**
 * Cooking-timer audio and browser-notification helpers.
 *
 * The chime is synthesized entirely with the Web Audio API so the app does not
 * need any bundled audio assets. Every helper is SSR-safe and degrades to a
 * silent no-op when the browser feature is unavailable.
 */

export type TimerNotificationPermission = NotificationPermission | 'unsupported'

interface BellNote {
  frequency: number
  delay: number
  duration: number
  gain: number
}

// A short, gentle C-major bell arpeggio.
const BELL_NOTES: readonly BellNote[] = [
  { frequency: 1046.5, delay: 0, duration: 1.1, gain: 0.14 }, // C6
  { frequency: 1318.51, delay: 0.14, duration: 1.1, gain: 0.12 }, // E6
  { frequency: 1567.98, delay: 0.28, duration: 1.5, gain: 0.11 }, // G6
]

let chimeContext: AudioContext | null = null

type AudioContextConstructor = typeof AudioContext

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (chimeContext && chimeContext.state !== 'closed') return chimeContext

  try {
    const legacyWindow = window as Window & { webkitAudioContext?: AudioContextConstructor }
    const Constructor: AudioContextConstructor | undefined =
      window.AudioContext ?? legacyWindow.webkitAudioContext
    if (!Constructor) return null
    chimeContext = new Constructor()
    return chimeContext
  } catch {
    return null
  }
}

function scheduleBellTone(
  context: AudioContext,
  frequency: number,
  startTime: number,
  duration: number,
  peakGain: number,
  type: OscillatorType,
  gainMultiplier: number,
): void {
  const oscillator = context.createOscillator()
  const gainNode = context.createGain()

  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, startTime)

  const attackEnd = startTime + 0.02
  const releaseTime = startTime + duration
  gainNode.gain.setValueAtTime(0.0001, startTime)
  gainNode.gain.exponentialRampToValueAtTime(Math.max(peakGain * gainMultiplier, 0.0001), attackEnd)
  gainNode.gain.exponentialRampToValueAtTime(0.0001, releaseTime)

  oscillator.connect(gainNode)
  gainNode.connect(context.destination)
  oscillator.start(startTime)
  oscillator.stop(releaseTime + 0.05)

  oscillator.onended = () => {
    try {
      oscillator.disconnect()
      gainNode.disconnect()
    } catch {
      // The context may already be closed; nothing else to clean up.
    }
  }
}

/**
 * Warms up the shared AudioContext from a user gesture so a later timer chime
 * is not blocked by browser autoplay policies. Safe to call repeatedly.
 */
export function primeTimerChime(): void {
  const context = getAudioContext()
  if (!context) return
  if (context.state === 'suspended') {
    void context.resume().catch(() => {})
  }
}

/**
 * Plays a pleasant bell/chime with the Web Audio API. No-ops when AudioContext
 * is unavailable or playback throws.
 */
export function playTimerChime(): void {
  const context = getAudioContext()
  if (!context) return

  try {
    if (context.state === 'suspended') {
      void context.resume().catch(() => {})
    }

    const startTime = context.currentTime + 0.03
    for (const note of BELL_NOTES) {
      const noteStart = startTime + note.delay
      // Fundamental sine plus a quiet octave shimmer for a bell-like tail.
      scheduleBellTone(context, note.frequency, noteStart, note.duration, note.gain, 'sine', 1)
      scheduleBellTone(
        context,
        note.frequency * 2,
        noteStart,
        note.duration * 0.55,
        note.gain,
        'triangle',
        0.18,
      )
    }
  } catch {
    // Audio is a nice-to-have; never let it break timer completion.
  }
}

/** Whether the browser exposes the Notification API in this environment. */
export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

/** Returns the current Notification permission, or `'unsupported'`. */
export function getNotificationPermission(): TimerNotificationPermission {
  if (!isNotificationSupported()) return 'unsupported'
  try {
    return Notification.permission
  } catch {
    return 'unsupported'
  }
}

/**
 * Requests browser Notification permission. Resolves to the resulting
 * permission, or `'unsupported'` when the API is unavailable.
 */
export async function requestNotificationPermission(): Promise<TimerNotificationPermission> {
  if (!isNotificationSupported()) return 'unsupported'
  try {
    return await Notification.requestPermission()
  } catch {
    return getNotificationPermission()
  }
}

export interface TimerNotificationOptions {
  /** Replaces an existing notification with the same tag. */
  tag?: string
}

/**
 * Shows a browser notification when permission has already been granted.
 * Returns `true` when the notification was created.
 */
export function showTimerNotification(
  title: string,
  body?: string,
  options?: TimerNotificationOptions,
): boolean {
  if (!isNotificationSupported() || getNotificationPermission() !== 'granted') return false

  try {
    const notification = new Notification(title, {
      body,
      tag: options?.tag,
      requireInteraction: true,
      // The timer already plays its own Web Audio chime.
      silent: true,
    })
    notification.onclick = () => {
      try {
        window.focus()
        notification.close()
      } catch {
        // Ignore focus/close failures.
      }
    }
    return true
  } catch {
    return false
  }
}
