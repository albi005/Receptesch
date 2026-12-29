import {
  CheckCircle2,
  CheckSquare,
  Circle,
  Clock,
  GitBranch,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer as TimerIcon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { getStepCookStatus, stepsToMermaid, type DiagramDirection } from '~/lib/dag'
import { segmentStepTextWithIngredients } from '~/lib/ingredientLinker'
import { formatCountdown } from '~/lib/labels'
import type { ScaledIngredient } from '~/lib/portionCalculator'
import type { RecipeStepDto } from '~/lib/types'
import { MermaidRenderer } from './MermaidRenderer'
import { useTimers } from './TimerProvider'

export interface ResolvedStepIngredient {
  ingredient: ScaledIngredient
  amountLabel: string
  isPartial: boolean
  note: string | null
  isAuto: boolean
}

interface CookModePanelProps {
  recipeId: number
  recipeTitle: string
  steps: RecipeStepDto[]
  completedSteps: Set<number>
  onToggleStep: (stepNumber: number) => void
  onResetProgress: () => void
  resolvedStepIngredients: Map<number, ResolvedStepIngredient[]>
  focusedIngredientId?: number | null
  hoveredIngredientId?: number | null
  pulseStepNumber?: number | null
  onHoverIngredient?: (ingredientId: number | null) => void
  onJumpToIngredient?: (ingredientId: number) => void
}

export function CookModePanel({
  recipeId,
  recipeTitle,
  steps,
  completedSteps,
  onToggleStep,
  onResetProgress,
  resolvedStepIngredients,
  focusedIngredientId = null,
  hoveredIngredientId = null,
  pulseStepNumber = null,
  onHoverIngredient,
  onJumpToIngredient,
}: CookModePanelProps) {
  const validNumbers = useMemo(() => new Set(steps.map((s) => s.stepNumber)), [steps])
  const { timers, startTimer, pauseTimer, resumeTimer } = useTimers()

  const [cookMode, setCookMode] = useState(true)
  const [direction, setDirection] = useState<DiagramDirection>('TD')

  const mermaidCode = useMemo(
    () =>
      stepsToMermaid(steps, {
        direction,
        completedSteps: cookMode ? completedSteps : undefined,
      }),
    [steps, direction, cookMode, completedSteps],
  )

  const doneCount = steps.filter((s) => completedSteps.has(s.stepNumber)).length
  const readyCount = steps.filter(
    (s) => getStepCookStatus(s, completedSteps, validNumbers) === 'ready',
  ).length
  const progressPct = steps.length > 0 ? Math.round((doneCount / steps.length) * 100) : 0

  const activeHighlightIngId = hoveredIngredientId ?? focusedIngredientId

  return (
    <section className="card cook-section">
      <div className="cook-toolbar">
        <div>
          <h2 className="section-title icon-heading">
            <GitBranch size={18} className="accent-icon" /> Elkészítés &amp; Folyamatábra
          </h2>
          <p className="muted-sm">
            {cookMode
              ? 'Kattints egy lépésre a kipipáláshoz, egy hozzávalóra a pontos mennyiséghez, vagy indíts időzítőt.'
              : 'Áttekintő nézet a lépések függőségi gráfjával, hozzávaló-hivatkozásokkal és időzítőkkel.'}
          </p>
        </div>

        <div className="cook-controls">
          <div className="segmented-control" role="tablist" aria-label="Nézet">
            <button
              type="button"
              role="tab"
              aria-selected={cookMode}
              className={cookMode ? 'seg-active' : ''}
              onClick={() => setCookMode(true)}
            >
              <CheckSquare size={14} /> Főzés mód
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!cookMode}
              className={!cookMode ? 'seg-active' : ''}
              onClick={() => setCookMode(false)}
            >
              Áttekintés
            </button>
          </div>

          <div className="segmented-control" aria-label="Elrendezés">
            <button
              type="button"
              className={direction === 'TD' ? 'seg-active' : ''}
              onClick={() => setDirection('TD')}
            >
              Fentről ↓
            </button>
            <button
              type="button"
              className={direction === 'LR' ? 'seg-active' : ''}
              onClick={() => setDirection('LR')}
            >
              Balról →
            </button>
          </div>
        </div>
      </div>

      <div className="cook-split-grid">
        <div className="cook-checklist-col">
          {cookMode && (
            <div className="progress-box">
              <div className="progress-meta">
                <span>
                  <strong>
                    {doneCount}/{steps.length}
                  </strong>{' '}
                  lépés kész
                </span>
                <div className="progress-meta-right">
                  <span>
                    {doneCount === steps.length
                      ? 'Minden kész — jó étvágyat!'
                      : `${readyCount} lépés végezhető most`}
                  </span>
                  {doneCount > 0 && (
                    <button
                      type="button"
                      className="btn-xs"
                      onClick={onResetProgress}
                      title="Haladás törlése"
                    >
                      <RotateCcw size={12} /> Alaphelyzet
                    </button>
                  )}
                </div>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}

          <div className="cook-list">
            {steps.map((step) => {
              const status = cookMode
                ? getStepCookStatus(step, completedSteps, validNumbers)
                : 'ready'
              const pendingDeps = step.dependsOn.filter(
                (d) => validNumbers.has(d) && !completedSteps.has(d),
              )
              const activeTimer = timers.find(
                (t) => t.recipeId === recipeId && t.stepNumber === step.stepNumber,
              )
              const stepIngs = resolvedStepIngredients.get(step.stepNumber) ?? []
              const stepIngById = new Map(stepIngs.map((si) => [si.ingredient.id, si]))

              const containsFocusedIng =
                activeHighlightIngId != null && stepIngById.has(activeHighlightIngId)
              const isPulsing = pulseStepNumber === step.stepNumber

              const descriptionSegments = step.description
                ? segmentStepTextWithIngredients(
                    step.description,
                    stepIngs.map((si) => ({
                      id: si.ingredient.id,
                      name: si.ingredient.name,
                    })),
                  )
                : []

              const handleStepTimerClick = (e: React.MouseEvent) => {
                e.stopPropagation()
                if (activeTimer?.status === 'running') {
                  pauseTimer(activeTimer.id)
                } else if (activeTimer?.status === 'paused') {
                  resumeTimer(activeTimer.id)
                } else {
                  startTimer({
                    label: `#${step.stepNumber}. ${step.title}`,
                    durationSec: step.durationMin * 60,
                    recipeId,
                    recipeTitle,
                    stepNumber: step.stepNumber,
                  })
                }
              }

              return (
                <div
                  key={step.stepNumber}
                  id={`cook-step-${step.stepNumber}`}
                  role={cookMode ? 'button' : undefined}
                  tabIndex={cookMode ? 0 : undefined}
                  className={[
                    'cook-item',
                    cookMode ? `cook-item-${status}` : '',
                    containsFocusedIng ? 'cook-item-ing-match' : '',
                    isPulsing ? 'cook-item-pulse' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={cookMode ? () => onToggleStep(step.stepNumber) : undefined}
                  onKeyDown={
                    cookMode
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            onToggleStep(step.stepNumber)
                          }
                        }
                      : undefined
                  }
                >
                  {cookMode && (
                    <div className="cook-item-icon">
                      {status === 'done' ? (
                        <CheckCircle2 size={19} color="#16a34a" />
                      ) : (
                        <Circle size={19} color={status === 'ready' ? '#ca8a04' : '#94a3b8'} />
                      )}
                    </div>
                  )}

                  <div className="cook-item-body">
                    <div className="cook-item-head">
                      <strong className="cook-item-title">
                        #{step.stepNumber}. {step.title}
                      </strong>
                      <div className="cook-item-badges">
                        {step.durationMin > 0 && (
                          <button
                            type="button"
                            className={`step-timer-btn ${
                              activeTimer?.status === 'running'
                                ? 'step-timer-running'
                                : activeTimer?.status === 'done'
                                  ? 'step-timer-done'
                                  : activeTimer?.status === 'paused'
                                    ? 'step-timer-paused'
                                    : ''
                            }`}
                            onClick={handleStepTimerClick}
                            title={
                              activeTimer?.status === 'running'
                                ? 'Időzítő szüneteltetése'
                                : activeTimer?.status === 'paused'
                                  ? 'Időzítő folytatása'
                                  : activeTimer?.status === 'done'
                                    ? 'Időzítő újraindítása'
                                    : `${step.durationMin} perces időzítő indítása`
                            }
                          >
                            {activeTimer?.status === 'running' ? (
                              <>
                                <Pause size={11} /> {formatCountdown(activeTimer.remainingSec)}
                              </>
                            ) : activeTimer?.status === 'paused' ? (
                              <>
                                <Play size={11} /> {formatCountdown(activeTimer.remainingSec)}
                              </>
                            ) : activeTimer?.status === 'done' ? (
                              <>
                                <TimerIcon size={11} /> Lejárt! (Újra)
                              </>
                            ) : (
                              <>
                                <Clock size={11} /> {step.durationMin} perc · Indítás
                              </>
                            )}
                          </button>
                        )}

                        {cookMode && (
                          <span className={`cook-badge cook-badge-${status}`}>
                            {status === 'done'
                              ? 'Kész'
                              : status === 'ready'
                                ? 'Végezhető'
                                : `Előfeltétel: ${pendingDeps.map((d) => `#${d}`).join(', ')}`}
                          </span>
                        )}
                      </div>
                    </div>

                    {descriptionSegments.length > 0 && (
                      <p className="cook-item-desc">
                        {descriptionSegments.map((seg, idx) => {
                          if (seg.type === 'text') {
                            return <span key={idx}>{seg.text}</span>
                          }
                          const resolved = stepIngById.get(seg.ingredient.id)
                          if (!resolved) return <span key={idx}>{seg.text}</span>
                          const isHighlighted = activeHighlightIngId === seg.ingredient.id
                          return (
                            <button
                              key={idx}
                              type="button"
                              className={`inline-ing-chip ${isHighlighted ? 'inline-ing-chip-active' : ''}`}
                              onMouseEnter={() => onHoverIngredient?.(seg.ingredient.id)}
                              onMouseLeave={() => onHoverIngredient?.(null)}
                              onClick={(e) => {
                                e.stopPropagation()
                                onJumpToIngredient?.(seg.ingredient.id)
                              }}
                              title={`${resolved.ingredient.name}: ${resolved.amountLabel}${
                                resolved.note ? ` (${resolved.note})` : ''
                              } — kattints a hozzávalóhoz ugráshoz`}
                            >
                              <span className="inline-ing-word">{seg.text}</span>
                              {resolved.amountLabel && (
                                <span className="inline-ing-qty">{resolved.amountLabel}</span>
                              )}
                            </button>
                          )
                        })}
                      </p>
                    )}

                    {stepIngs.length > 0 && (
                      <div className="step-ing-strip" aria-label="Lépés hozzávalói">
                        {stepIngs.map((si) => {
                          const isHighlighted = activeHighlightIngId === si.ingredient.id
                          return (
                            <button
                              key={si.ingredient.id}
                              type="button"
                              className={[
                                'step-ing-pill',
                                si.isAuto ? 'step-ing-pill-auto' : '',
                                isHighlighted ? 'step-ing-pill-active' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              onMouseEnter={() => onHoverIngredient?.(si.ingredient.id)}
                              onMouseLeave={() => onHoverIngredient?.(null)}
                              onClick={(e) => {
                                e.stopPropagation()
                                onJumpToIngredient?.(si.ingredient.id)
                              }}
                              title={
                                si.isAuto
                                  ? `Automatikusan párosítva — ugrás: ${si.ingredient.name}`
                                  : `Ugrás a hozzávalóhoz: ${si.ingredient.name}`
                              }
                            >
                              {si.isAuto && <Sparkles size={10} aria-hidden="true" />}
                              {si.amountLabel && <strong>{si.amountLabel}</strong>}
                              <span>{si.ingredient.name}</span>
                              {si.note && <em className="step-ing-note">({si.note})</em>}
                            </button>
                          )
                        })}
                      </div>
                    )}

                    {!cookMode && step.dependsOn.length > 0 && (
                      <small className="dep-note">
                        Előfeltétel: {step.dependsOn.map((d) => `#${d}`).join(', ')}
                      </small>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="cook-diagram-col">
          <MermaidRenderer
            code={mermaidCode}
            title={
              cookMode
                ? 'Interaktív folyamatábra (kattints a csomópontokra)'
                : 'Automatikusan generált folyamatábra'
            }
            onStepNodeClick={cookMode ? onToggleStep : undefined}
          />

          {cookMode && (
            <div className="legend-bar">
              <span>
                <i className="swatch swatch-done" /> Kész (kattints a visszavonáshoz)
              </span>
              <span>
                <i className="swatch swatch-ready" /> Most végezhető (párhuzamosítható)
              </span>
              <span>
                <i className="swatch swatch-locked" /> Korábbi lépésre vár
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
