import { Link } from '@tanstack/react-router'
import {
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer as TimerIcon,
  Trash2,
  X,
} from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { formatCountdown } from '~/lib/labels'
import { useTimers, type Timer } from '~/components/TimerProvider'

const STATUS_PRIORITY: Record<Timer['status'], number> = {
  running: 0,
  paused: 1,
  done: 2,
}

const STATUS_LABELS: Record<Timer['status'], string> = {
  running: 'Aktív',
  paused: 'Szüneteltetve',
  done: 'Lejárt',
}

const QUICK_PRESETS_MIN = [1, 3, 5, 10, 15]

function TimerCard({ timer }: { timer: Timer }) {
  const { pauseTimer, resumeTimer, resetTimer, addMinutes, removeTimer } = useTimers()
  const isDone = timer.status === 'done'
  const progressPct =
    timer.durationSec > 0
      ? Math.min(100, Math.max(0, (timer.remainingSec / timer.durationSec) * 100))
      : 0

  return (
    <article className={`timer-card timer-card-${timer.status}`} data-status={timer.status}>
      <div className="timer-card-head">
        <div className="timer-card-meta">
          <div className="timer-card-label-row">
            <h3 className="timer-card-label">{timer.label}</h3>
            <span className={`timer-card-status timer-card-status-${timer.status}`}>
              {isDone && <CheckCircle2 size={11} aria-hidden="true" />}
              {STATUS_LABELS[timer.status]}
            </span>
          </div>
          {timer.recipeId != null && (
            <Link
              to="/recipes/$id"
              params={{ id: String(timer.recipeId) }}
              className="timer-card-recipe-link"
            >
              <BookOpen size={13} aria-hidden="true" />
              <span className="timer-card-recipe-title">{timer.recipeTitle ?? 'Recept'}</span>
              {timer.stepNumber != null && (
                <span className="timer-card-recipe-step">· {timer.stepNumber}. lépés</span>
              )}
            </Link>
          )}
        </div>
        <div className="timer-card-countdown">{formatCountdown(timer.remainingSec)}</div>
      </div>

      <div
        className="timer-card-progress"
        role="progressbar"
        aria-label={`${timer.label} haladása`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progressPct)}
      >
        <div className="timer-card-progress-bar" style={{ width: `${progressPct}%` }} />
      </div>

      <div className="timer-card-controls">
        {timer.status === 'running' && (
          <button
            type="button"
            className="timer-control-button"
            onClick={() => pauseTimer(timer.id)}
            aria-label={`${timer.label} szüneteltetése`}
            title="Szüneteltetés"
          >
            <Pause size={14} aria-hidden="true" />
          </button>
        )}
        {timer.status === 'paused' && (
          <button
            type="button"
            className="timer-control-button timer-control-primary"
            onClick={() => resumeTimer(timer.id)}
            aria-label={`${timer.label} folytatása`}
            title="Folytatás"
          >
            <Play size={14} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="timer-control-button"
          onClick={() => addMinutes(timer.id, 1)}
          aria-label={`${timer.label}: 1 perc hozzáadása`}
          title="1 perc hozzáadása"
        >
          +1p
        </button>
        <button
          type="button"
          className="timer-control-button"
          onClick={() => resetTimer(timer.id)}
          aria-label={`${timer.label} újraindítása`}
          title="Újraindítás"
        >
          <RotateCcw size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="timer-control-button timer-control-danger"
          onClick={() => removeTimer(timer.id)}
          aria-label={`${timer.label} eltávolítása`}
          title="Eltávolítás"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </article>
  )
}

export function TimerDock() {
  const {
    timers,
    startTimer,
    clearDoneTimers,
    notificationPermission,
    requestNotificationPermission,
  } = useTimers()

  const [expanded, setExpanded] = useState(false)
  const [quickLabel, setQuickLabel] = useState('')
  const [quickMinutes, setQuickMinutes] = useState('5')

  const sortedTimers = useMemo(
    () =>
      [...timers].sort((a, b) => {
        const byStatus = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]
        if (byStatus !== 0) return byStatus
        if (a.status === 'running' && b.status === 'running') {
          return a.remainingSec - b.remainingSec
        }
        return a.createdAt - b.createdAt
      }),
    [timers],
  )

  const nearestTimer = useMemo(() => {
    const running = timers.filter((timer) => timer.status === 'running')
    const candidates =
      running.length > 0 ? running : timers.filter((timer) => timer.status === 'paused')
    if (candidates.length === 0) return null
    return candidates.reduce((nearest, timer) =>
      timer.remainingSec < nearest.remainingSec ? timer : nearest,
    )
  }, [timers])

  const doneCount = timers.filter((timer) => timer.status === 'done').length
  const hasDone = doneCount > 0

  if (timers.length === 0) return null

  const startQuick = (minutes: number) => {
    if (!Number.isFinite(minutes) || minutes <= 0) return
    const durationSec = Math.max(1, Math.round(minutes * 60))
    const trimmedLabel = quickLabel.trim()
    const label = trimmedLabel || `Gyors időzítő (${minutes} perc)`
    startTimer({ label, durationSec })
    setQuickLabel('')
    setExpanded(true)
  }

  const handleQuickAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const minutes = Number(quickMinutes.replace(',', '.'))
    startQuick(minutes)
  }

  const showToolbar = notificationPermission === 'default' || doneCount > 0

  return (
    <aside
      className={[
        'timer-dock',
        expanded ? 'timer-dock-expanded' : 'timer-dock-collapsed',
        hasDone ? 'timer-dock-done' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label="Időzítők"
    >
      <button
        type="button"
        className="timer-dock-toggle"
        onClick={() => setExpanded((previous) => !previous)}
        aria-expanded={expanded}
      >
        <span className="timer-dock-toggle-icon" aria-hidden="true">
          <TimerIcon size={18} />
        </span>
        {expanded ? (
          <span className="timer-dock-title">Időzítők</span>
        ) : (
          <span className="timer-dock-collapsed-info">
            <span className="timer-dock-collapsed-label">Időzítők</span>
            <span className="timer-dock-collapsed-time">
              {nearestTimer
                ? formatCountdown(nearestTimer.remainingSec)
                : hasDone
                  ? 'Lejárt'
                  : '—'}
            </span>
          </span>
        )}
        <span className="timer-dock-badge" aria-label={`${timers.length} időzítő`}>
          {timers.length}
        </span>
        {hasDone && <span className="timer-dock-done-dot" aria-hidden="true" />}
        <span className="timer-dock-chevron" aria-hidden="true">
          {expanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </span>
      </button>

      {expanded && (
        <div className="timer-dock-panel">
          {showToolbar && (
            <div className="timer-dock-toolbar">
              {notificationPermission === 'default' && (
                <button
                  type="button"
                  className="timer-notify-button"
                  onClick={() => {
                    void requestNotificationPermission()
                  }}
                >
                  <Bell size={14} aria-hidden="true" />
                  Értesítések engedélyezése
                </button>
              )}
              {doneCount > 0 && (
                <button type="button" className="timer-clear-done" onClick={clearDoneTimers}>
                  <Trash2 size={14} aria-hidden="true" />
                  Lejártak törlése
                </button>
              )}
            </div>
          )}

          <div className="timer-list">
            {sortedTimers.map((timer) => (
              <TimerCard key={timer.id} timer={timer} />
            ))}
          </div>

          <form className="timer-quick-add" onSubmit={handleQuickAdd}>
            <div className="timer-quick-add-head">
              <span className="timer-quick-add-title">
                <Plus size={14} aria-hidden="true" />
                Gyors időzítő
              </span>
              <div className="timer-preset-row" aria-label="Gyors időtartamok">
                {QUICK_PRESETS_MIN.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`timer-preset-chip ${Number(quickMinutes) === m ? 'active' : ''}`}
                    onClick={() => setQuickMinutes(String(m))}
                  >
                    {m}p
                  </button>
                ))}
              </div>
            </div>
            <div className="timer-quick-add-row">
              <input
                type="text"
                className="timer-quick-add-label"
                placeholder="Megnevezés (opcionális)"
                aria-label="Időzítő megnevezése"
                value={quickLabel}
                onChange={(event) => setQuickLabel(event.target.value)}
                maxLength={80}
              />
              <div className="timer-minutes-field">
                <input
                  type="number"
                  className="timer-quick-add-minutes"
                  placeholder="5"
                  aria-label="Időtartam percben"
                  min={1}
                  max={1440}
                  step={1}
                  value={quickMinutes}
                  onChange={(event) => setQuickMinutes(event.target.value)}
                  required
                />
                <span className="timer-minutes-unit">perc</span>
              </div>
              <button type="submit" className="timer-quick-add-submit">
                <TimerIcon size={14} aria-hidden="true" />
                Indítás
              </button>
            </div>
          </form>
        </div>
      )}
    </aside>
  )
}
