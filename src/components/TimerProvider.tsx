import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  getNotificationPermission,
  playTimerChime,
  primeTimerChime,
  requestNotificationPermission as requestBrowserNotificationPermission,
  showTimerNotification,
  type TimerNotificationPermission,
} from '~/lib/timerSound'

export type TimerStatus = 'running' | 'paused' | 'done'

export interface Timer {
  id: string
  label: string
  durationSec: number
  remainingSec: number
  status: TimerStatus
  recipeId?: number
  recipeTitle?: string
  stepNumber?: number
  /** Epoch milliseconds when a running timer finishes; `null` otherwise. */
  endsAt: number | null
  createdAt: number
  finishedAt: number | null
}

export interface StartTimerInput {
  label: string
  durationSec: number
  recipeId?: number
  recipeTitle?: string
  stepNumber?: number
  id?: string
}

export interface TimersContextValue {
  timers: Timer[]
  startTimer: (input: StartTimerInput) => string
  pauseTimer: (id: string) => void
  resumeTimer: (id: string) => void
  resetTimer: (id: string) => void
  addMinutes: (id: string, minutes: number) => void
  removeTimer: (id: string) => void
  clearDoneTimers: () => void
  notificationPermission: TimerNotificationPermission
  requestNotificationPermission: () => Promise<TimerNotificationPermission>
}

export type { TimerNotificationPermission }

const STORAGE_KEY = 'receptesch:timers:v1'
const TICK_INTERVAL_MS = 250
const DEFAULT_TIMER_LABEL = 'Időzítő'

const TimersContext = createContext<TimersContextValue | null>(null)

function generateTimerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID()
    } catch {
      // Fall through to the timestamp-based fallback.
    }
  }
  return `timer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function normalizeDuration(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 60
  return Math.max(1, Math.round(durationSec))
}

function normalizeLabel(label: string): string {
  const trimmed = label.trim()
  return trimmed.length > 0 ? trimmed : DEFAULT_TIMER_LABEL
}

function remainingFrom(
  timer: Pick<Timer, 'status' | 'remainingSec' | 'endsAt'>,
  at: number,
): number {
  if (timer.status === 'done') return 0
  if (timer.status === 'running' && timer.endsAt != null) {
    return Math.max(0, (timer.endsAt - at) / 1000)
  }
  return Math.max(0, timer.remainingSec)
}

function createRunningTimer(
  params: {
    id: string
    label: string
    durationSec: number
    recipeId?: number
    recipeTitle?: string
    stepNumber?: number
    createdAt: number
  },
  at: number,
): Timer {
  return {
    id: params.id,
    label: params.label,
    durationSec: params.durationSec,
    remainingSec: params.durationSec,
    status: 'running',
    ...(params.recipeId != null ? { recipeId: params.recipeId } : {}),
    ...(params.recipeTitle ? { recipeTitle: params.recipeTitle } : {}),
    ...(params.stepNumber != null ? { stepNumber: params.stepNumber } : {}),
    endsAt: at + params.durationSec * 1000,
    createdAt: params.createdAt,
    finishedAt: null,
  }
}

function sanitizeTimer(raw: unknown, now: number): Timer | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>

  if (typeof value.id !== 'string' || value.id.length === 0) return null

  const rawDuration = value.durationSec
  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    return null
  }
  const durationSec = Math.max(1, rawDuration)
  const label =
    typeof value.label === 'string' && value.label.trim().length > 0
      ? value.label.trim()
      : DEFAULT_TIMER_LABEL

  let status: TimerStatus =
    value.status === 'running' || value.status === 'paused' || value.status === 'done'
      ? value.status
      : 'paused'

  const recipeId =
    typeof value.recipeId === 'number' && Number.isFinite(value.recipeId)
      ? value.recipeId
      : undefined
  const recipeTitle =
    typeof value.recipeTitle === 'string' && value.recipeTitle.length > 0
      ? value.recipeTitle
      : undefined
  const stepNumber =
    typeof value.stepNumber === 'number' && Number.isFinite(value.stepNumber)
      ? value.stepNumber
      : undefined
  const createdAt =
    typeof value.createdAt === 'number' && Number.isFinite(value.createdAt)
      ? value.createdAt
      : now

  let endsAt =
    typeof value.endsAt === 'number' && Number.isFinite(value.endsAt) ? value.endsAt : null
  let remainingSec =
    typeof value.remainingSec === 'number' && Number.isFinite(value.remainingSec)
      ? Math.max(0, value.remainingSec)
      : durationSec
  let finishedAt =
    typeof value.finishedAt === 'number' && Number.isFinite(value.finishedAt)
      ? value.finishedAt
      : null

  if (status === 'done') {
    remainingSec = 0
    endsAt = null
    if (finishedAt == null) finishedAt = createdAt
  } else if (status === 'running') {
    if (endsAt == null) {
      if (remainingSec > 0) {
        endsAt = now + remainingSec * 1000
      } else {
        status = 'done'
        remainingSec = 0
        finishedAt = now
      }
    } else {
      remainingSec = Math.max(0, (endsAt - now) / 1000)
    }
  } else {
    // paused
    endsAt = null
    if (remainingSec <= 0) {
      status = 'done'
      remainingSec = 0
      finishedAt = finishedAt ?? now
    }
  }

  return {
    id: value.id,
    label,
    durationSec,
    remainingSec,
    status,
    ...(recipeId != null ? { recipeId } : {}),
    ...(recipeTitle ? { recipeTitle } : {}),
    ...(stepNumber != null ? { stepNumber } : {}),
    endsAt,
    createdAt,
    finishedAt,
  }
}

function loadTimers(): Timer[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    const now = Date.now()
    const seen = new Set<string>()
    const result: Timer[] = []
    for (const entry of parsed) {
      const timer = sanitizeTimer(entry, now)
      if (!timer || seen.has(timer.id)) continue
      seen.add(timer.id)
      result.push(timer)
    }
    return result
  } catch {
    return []
  }
}

function saveTimers(timers: Timer[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(timers))
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

interface TimerProviderProps {
  children: ReactNode
}

export function TimerProvider({ children }: TimerProviderProps) {
  const [timers, setTimers] = useState<Timer[]>([])
  const timersRef = useRef<Timer[]>([])
  const handledDoneRef = useRef<Set<string>>(new Set())
  const [now, setNow] = useState(() => Date.now())
  const [hydrated, setHydrated] = useState(false)
  const [notificationPermission, setNotificationPermission] =
    useState<TimerNotificationPermission>('default')

  const commit = useCallback((next: Timer[]) => {
    timersRef.current = next
    setTimers(next)
  }, [])

  // Load persisted timers after mount so SSR and the first client render match.
  useEffect(() => {
    const loaded = loadTimers()
    timersRef.current = loaded
    setTimers(loaded)
    setNow(Date.now())
    setNotificationPermission(getNotificationPermission())
    setHydrated(true)
  }, [])

  // Sync permission changes made in browser settings.
  useEffect(() => {
    if (!hydrated) return
    const syncPermission = () => setNotificationPermission(getNotificationPermission())
    window.addEventListener('focus', syncPermission)
    document.addEventListener('visibilitychange', syncPermission)
    return () => {
      window.removeEventListener('focus', syncPermission)
      document.removeEventListener('visibilitychange', syncPermission)
    }
  }, [hydrated])

  // Persist timer state (running timers store `endsAt`, not a ticking value).
  useEffect(() => {
    if (!hydrated) return
    saveTimers(timers)
  }, [hydrated, timers])

  // Unlock audio on the first user gesture so the completion chime can play.
  useEffect(() => {
    if (!hydrated) return
    const unlock = () => primeTimerChime()
    window.addEventListener('pointerdown', unlock, { once: true, passive: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [hydrated])

  const hasRunningTimer = timers.some((timer) => timer.status === 'running')

  // Tick while any timer is running. Remaining time is always recomputed from
  // `endsAt`, so throttled background tabs still finish accurately.
  useEffect(() => {
    if (!hasRunningTimer) return
    setNow(Date.now())
    const intervalId = window.setInterval(() => setNow(Date.now()), TICK_INTERVAL_MS)
    const refreshNow = () => setNow(Date.now())
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshNow()
    }
    window.addEventListener('focus', refreshNow)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.clearInterval(intervalId)
      window.removeEventListener('focus', refreshNow)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [hasRunningTimer])

  // Finalize expired timers, chime once, and notify when permitted.
  useEffect(() => {
    if (!hydrated || timers.length === 0) return

    const expired = timers.filter(
      (timer) =>
        timer.status === 'running' &&
        timer.endsAt != null &&
        timer.endsAt <= now &&
        !handledDoneRef.current.has(timer.id),
    )
    if (expired.length === 0) return

    for (const timer of expired) {
      handledDoneRef.current.add(timer.id)
    }
    const expiredIds = new Set(expired.map((timer) => timer.id))
    const finishedAt = now

    setTimers((prev) => {
      let changed = false
      const next = prev.map((timer) => {
        if (
          timer.status === 'running' &&
          timer.endsAt != null &&
          timer.endsAt <= finishedAt &&
          expiredIds.has(timer.id)
        ) {
          changed = true
          return {
            ...timer,
            status: 'done' as const,
            remainingSec: 0,
            endsAt: null,
            finishedAt,
          }
        }
        return timer
      })
      const resolved = changed ? next : prev
      timersRef.current = resolved
      return resolved
    })

    playTimerChime()
    for (const timer of expired) {
      showTimerNotification('Időzítő lejárt', timer.label, {
        tag: `receptesch-timer-${timer.id}`,
      })
    }
  }, [hydrated, now, timers])

  const startTimer = useCallback(
    (input: StartTimerInput): string => {
      const at = Date.now()
      const durationSec = normalizeDuration(input.durationSec)
      const providedLabel = input.label.trim()
      const label = normalizeLabel(input.label)
      const current = timersRef.current

      const byId = input.id ? current.find((timer) => timer.id === input.id) : undefined
      const byRecipeStep =
        input.recipeId != null && input.stepNumber != null
          ? current.find(
              (timer) =>
                timer.recipeId === input.recipeId && timer.stepNumber === input.stepNumber,
            )
          : undefined
      const existing = byId ?? byRecipeStep

      if (byId) {
        // Explicit id: restart the existing timer from its full duration.
        const restarted: Timer = {
          ...createRunningTimer(
            {
              id: byId.id,
              label: providedLabel || byId.label,
              durationSec,
              recipeId: input.recipeId ?? byId.recipeId,
              recipeTitle: input.recipeTitle ?? byId.recipeTitle,
              stepNumber: input.stepNumber ?? byId.stepNumber,
              createdAt: byId.createdAt,
            },
            at,
          ),
        }
        handledDoneRef.current.delete(byId.id)
        commit(current.map((timer) => (timer.id === byId.id ? restarted : timer)))
        return byId.id
      }

      if (existing && byRecipeStep) {
        const match = byRecipeStep
        const nextLabel = providedLabel || match.label

        if (match.status === 'running') {
          // Already ticking: focus/keep it instead of creating a duplicate.
          const updated: Timer = {
            ...match,
            label: nextLabel,
            recipeTitle: input.recipeTitle ?? match.recipeTitle,
          }
          if (updated.label !== match.label || updated.recipeTitle !== match.recipeTitle) {
            commit(current.map((timer) => (timer.id === match.id ? updated : timer)))
          }
          return match.id
        }

        if (match.status === 'paused') {
          // Resume the paused timer where it left off.
          const remaining = remainingFrom(match, at)
          const resumed: Timer = {
            ...match,
            label: nextLabel,
            recipeTitle: input.recipeTitle ?? match.recipeTitle,
            status: 'running',
            remainingSec: remaining > 0 ? remaining : match.durationSec,
            endsAt: at + (remaining > 0 ? remaining : match.durationSec) * 1000,
            finishedAt: null,
          }
          handledDoneRef.current.delete(match.id)
          commit(current.map((timer) => (timer.id === match.id ? resumed : timer)))
          return match.id
        }

        // Done: restart it cleanly with the requested duration.
        const restarted = createRunningTimer(
          {
            id: match.id,
            label: nextLabel,
            durationSec,
            recipeId: input.recipeId ?? match.recipeId,
            recipeTitle: input.recipeTitle ?? match.recipeTitle,
            stepNumber: input.stepNumber ?? match.stepNumber,
            createdAt: match.createdAt,
          },
          at,
        )
        handledDoneRef.current.delete(match.id)
        commit(current.map((timer) => (timer.id === match.id ? restarted : timer)))
        return match.id
      }

      // Create a new timer.
      let newId = input.id ?? generateTimerId()
      if (current.some((timer) => timer.id === newId)) {
        newId = generateTimerId()
      }
      const created = createRunningTimer(
        {
          id: newId,
          label,
          durationSec,
          recipeId: input.recipeId,
          recipeTitle: input.recipeTitle,
          stepNumber: input.stepNumber,
          createdAt: at,
        },
        at,
      )
      handledDoneRef.current.delete(newId)
      commit([...current, created])
      return newId
    },
    [commit],
  )

  const pauseTimer = useCallback(
    (id: string) => {
      const at = Date.now()
      const current = timersRef.current
      const target = current.find((timer) => timer.id === id)
      if (!target || target.status !== 'running') return

      const remainingSec = remainingFrom(target, at)
      let finishedNow = false
      const next = current.map((timer) => {
        if (timer.id !== id) return timer
        if (remainingSec <= 0) {
          finishedNow = true
          return {
            ...timer,
            status: 'done' as const,
            remainingSec: 0,
            endsAt: null,
            finishedAt: at,
          }
        }
        return {
          ...timer,
          status: 'paused' as const,
          remainingSec,
          endsAt: null,
          finishedAt: null,
        }
      })
      if (finishedNow && !handledDoneRef.current.has(id)) {
        handledDoneRef.current.add(id)
        playTimerChime()
        showTimerNotification('Időzítő lejárt', target.label, {
          tag: `receptesch-timer-${id}`,
        })
      }
      commit(next)
    },
    [commit],
  )

  const resumeTimer = useCallback(
    (id: string) => {
      const at = Date.now()
      const current = timersRef.current
      const target = current.find((timer) => timer.id === id)
      if (!target || target.status !== 'paused') return

      const remainingSec =
        target.remainingSec > 0 ? Math.max(0, target.remainingSec) : target.durationSec
      const resumed: Timer = {
        ...target,
        status: 'running',
        remainingSec,
        endsAt: at + remainingSec * 1000,
        finishedAt: null,
      }
      handledDoneRef.current.delete(id)
      commit(current.map((timer) => (timer.id === id ? resumed : timer)))
    },
    [commit],
  )

  const resetTimer = useCallback(
    (id: string) => {
      const at = Date.now()
      const current = timersRef.current
      const target = current.find((timer) => timer.id === id)
      if (!target) return

      const durationSec = Math.max(1, target.durationSec)
      const restarted: Timer = {
        ...target,
        status: 'running',
        durationSec,
        remainingSec: durationSec,
        endsAt: at + durationSec * 1000,
        finishedAt: null,
      }
      handledDoneRef.current.delete(id)
      commit(current.map((timer) => (timer.id === id ? restarted : timer)))
    },
    [commit],
  )

  const addMinutes = useCallback(
    (id: string, minutes: number) => {
      if (!Number.isFinite(minutes)) return
      const deltaSec = Math.round(minutes * 60)
      if (deltaSec === 0) return

      const at = Date.now()
      const current = timersRef.current
      const target = current.find((timer) => timer.id === id)
      if (!target) return

      if (target.status === 'done') {
        if (deltaSec <= 0) return
        const restarted: Timer = {
          ...target,
          status: 'running',
          durationSec: deltaSec,
          remainingSec: deltaSec,
          endsAt: at + deltaSec * 1000,
          finishedAt: null,
        }
        handledDoneRef.current.delete(id)
        commit(current.map((timer) => (timer.id === id ? restarted : timer)))
        return
      }

      if (target.status === 'running') {
        const baseEndsAt =
          target.endsAt != null ? target.endsAt : at + Math.max(0, target.remainingSec) * 1000
        const newEndsAt = Math.max(at, baseEndsAt + deltaSec * 1000)
        const newRemaining = Math.max(0, (newEndsAt - at) / 1000)
        const updated: Timer = {
          ...target,
          durationSec: Math.max(1, target.durationSec + deltaSec),
          remainingSec: newRemaining,
          endsAt: newEndsAt,
        }
        commit(current.map((timer) => (timer.id === id ? updated : timer)))
        return
      }

      // paused
      const newRemaining = target.remainingSec + deltaSec
      if (newRemaining <= 0) {
        const finished: Timer = {
          ...target,
          status: 'done',
          remainingSec: 0,
          endsAt: null,
          finishedAt: at,
        }
        if (!handledDoneRef.current.has(id)) {
          handledDoneRef.current.add(id)
          playTimerChime()
          showTimerNotification('Időzítő lejárt', target.label, {
            tag: `receptesch-timer-${id}`,
          })
        }
        commit(current.map((timer) => (timer.id === id ? finished : timer)))
        return
      }

      const updated: Timer = {
        ...target,
        durationSec: Math.max(1, target.durationSec + deltaSec),
        remainingSec: newRemaining,
      }
      commit(current.map((timer) => (timer.id === id ? updated : timer)))
    },
    [commit],
  )

  const removeTimer = useCallback(
    (id: string) => {
      handledDoneRef.current.delete(id)
      commit(timersRef.current.filter((timer) => timer.id !== id))
    },
    [commit],
  )

  const clearDoneTimers = useCallback(() => {
    const current = timersRef.current
    for (const timer of current) {
      if (timer.status === 'done') handledDoneRef.current.delete(timer.id)
    }
    commit(current.filter((timer) => timer.status !== 'done'))
  }, [commit])

  const requestNotificationPermission = useCallback(async () => {
    const result = await requestBrowserNotificationPermission()
    setNotificationPermission(result)
    return result
  }, [])

  // Recompute `remainingSec` from `endsAt` on every tick for running timers.
  const visibleTimers = useMemo<Timer[]>(
    () =>
      timers.map((timer) => {
        if (timer.status === 'running') {
          const remainingSec = remainingFrom(timer, now)
          if (remainingSec === timer.remainingSec) return timer
          return { ...timer, remainingSec }
        }
        if (timer.status === 'done' && timer.remainingSec !== 0) {
          return { ...timer, remainingSec: 0 }
        }
        return timer
      }),
    [now, timers],
  )

  const value = useMemo<TimersContextValue>(
    () => ({
      timers: visibleTimers,
      startTimer,
      pauseTimer,
      resumeTimer,
      resetTimer,
      addMinutes,
      removeTimer,
      clearDoneTimers,
      notificationPermission,
      requestNotificationPermission,
    }),
    [
      visibleTimers,
      startTimer,
      pauseTimer,
      resumeTimer,
      resetTimer,
      addMinutes,
      removeTimer,
      clearDoneTimers,
      notificationPermission,
      requestNotificationPermission,
    ],
  )

  return <TimersContext.Provider value={value}>{children}</TimersContext.Provider>
}

export function useTimers(): TimersContextValue {
  const context = useContext(TimersContext)
  if (!context) {
    throw new Error('useTimers csak TimerProvider-en belül használható.')
  }
  return context
}
