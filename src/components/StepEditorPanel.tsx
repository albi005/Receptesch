import { Plus, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { wouldCreateCycle, type DagStepLike } from '~/lib/dag'
import { findMentionedIngredients } from '~/lib/ingredientLinker'
import { UNIT_LABELS } from '~/lib/labels'
import type { IngredientDraft } from './IngredientEditorPanel'

export interface StepIngredientDraft {
  ingredientKey: number
  amount: string
  note: string
}

export interface StepDraft extends DagStepLike {
  ingredients: StepIngredientDraft[]
}

interface StepEditorPanelProps {
  steps: StepDraft[]
  ingredients: IngredientDraft[]
  onStepsChange: (steps: StepDraft[]) => void
}

export function StepEditorPanel({ steps, ingredients, onStepsChange }: StepEditorPanelProps) {
  const [expandedDetailKey, setExpandedDetailKey] = useState<string | null>(null)
  const namedIngredients = ingredients.filter((i) => i.name.trim().length > 0)

  const toggleDependency = (stepNumber: number, depNumber: number) => {
    onStepsChange(
      steps.map((s) => {
        if (s.stepNumber !== stepNumber) return s
        const exists = s.dependsOn.includes(depNumber)
        if (exists) {
          return { ...s, dependsOn: s.dependsOn.filter((d) => d !== depNumber) }
        }
        if (wouldCreateCycle(steps, depNumber, stepNumber)) {
          return s
        }
        return { ...s, dependsOn: [...s.dependsOn, depNumber].sort((a, b) => a - b) }
      }),
    )
  }

  const toggleStepIngredient = (stepNumber: number, ingredientKey: number) => {
    onStepsChange(
      steps.map((s) => {
        if (s.stepNumber !== stepNumber) return s
        const exists = s.ingredients.some((i) => i.ingredientKey === ingredientKey)
        if (exists) {
          return {
            ...s,
            ingredients: s.ingredients.filter((i) => i.ingredientKey !== ingredientKey),
          }
        }
        return {
          ...s,
          ingredients: [...s.ingredients, { ingredientKey, amount: '', note: '' }],
        }
      }),
    )
  }

  const updateStepIngredient = (
    stepNumber: number,
    ingredientKey: number,
    patch: Partial<StepIngredientDraft>,
  ) => {
    onStepsChange(
      steps.map((s) => {
        if (s.stepNumber !== stepNumber) return s
        return {
          ...s,
          ingredients: s.ingredients.map((i) =>
            i.ingredientKey === ingredientKey ? { ...i, ...patch } : i,
          ),
        }
      }),
    )
  }

  const autoLinkAllSteps = () => {
    if (namedIngredients.length === 0) return
    const candidates = namedIngredients.map((i) => ({ id: i.key, name: i.name.trim() }))
    onStepsChange(
      steps.map((s) => {
        const matchedKeys = findMentionedIngredients(`${s.title} ${s.description}`, candidates)
        const existingKeys = new Set(s.ingredients.map((i) => i.ingredientKey))
        const additions = matchedKeys
          .filter((k) => !existingKeys.has(k))
          .map((ingredientKey) => ({ ingredientKey, amount: '', note: '' }))
        if (additions.length === 0) return s
        return { ...s, ingredients: [...s.ingredients, ...additions] }
      }),
    )
  }

  const updateStep = (stepNumber: number, patch: Partial<StepDraft>) => {
    onStepsChange(steps.map((s) => (s.stepNumber === stepNumber ? { ...s, ...patch } : s)))
  }

  const addStep = () => {
    const nextNumber = steps.reduce((max, s) => Math.max(max, s.stepNumber), 0) + 1
    const prevNumber = steps[steps.length - 1]?.stepNumber
    onStepsChange([
      ...steps,
      {
        stepNumber: nextNumber,
        title: `${nextNumber}. lépés`,
        description: '',
        durationMin: 5,
        dependsOn: prevNumber ? [prevNumber] : [],
        ingredients: [],
      },
    ])
  }

  const removeStep = (stepNumber: number) => {
    onStepsChange(
      steps
        .filter((s) => s.stepNumber !== stepNumber)
        .map((s) => ({
          ...s,
          dependsOn: s.dependsOn.filter((d) => d !== stepNumber),
        })),
    )
  }

  return (
    <div className="step-editor-wrap">
      <div className="card-header-row">
        <div>
          <h3 className="section-subtitle">Lépések, hozzávalók &amp; függőségek</h3>
          <p className="muted-sm">
            Kapcsold össze a lépéseket a hozzávalókkal (opcionálisan részmennyiséggel is).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {steps.length > 0 && namedIngredients.length > 0 && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={autoLinkAllSteps}
              title="Lépésleírások alapján automatikusan beköti a hozzávalókat"
            >
              <Sparkles size={14} /> Auto-párosítás
            </button>
          )}
          <button type="button" className="btn btn-outline btn-sm" onClick={addStep}>
            <Plus size={14} /> Lépés hozzáadása
          </button>
        </div>
      </div>

      {steps.length === 0 ? (
        <div className="empty-inline">
          Még nincs lépés megadva. Kattints a <strong>Lépés hozzáadása</strong> gombra
          folyamatábra készítéséhez!
        </div>
      ) : (
        <div className="dep-step-list">
          {steps.map((step) => {
            const selectedByKey = new Map(step.ingredients.map((si) => [si.ingredientKey, si]))
            return (
              <div key={step.stepNumber} className="dep-step-card">
                <div className="dep-step-top">
                  <span className="step-num">#{step.stepNumber}</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    className="dep-title-input"
                    value={step.title}
                    onChange={(e) => updateStep(step.stepNumber, { title: e.target.value })}
                    placeholder="Lépés rövid címe"
                  />
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    className="dep-dur-input"
                    value={step.durationMin}
                    onChange={(e) =>
                      updateStep(step.stepNumber, {
                        durationMin: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    title="Időtartam percben"
                  />
                  <span className="unit-lbl">perc</span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => removeStep(step.stepNumber)}
                    title="Lépés törlése"
                    aria-label="Lépés törlése"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <input
                  type="text"
                  maxLength={1000}
                  className="dep-desc-input"
                  value={step.description}
                  onChange={(e) => updateStep(step.stepNumber, { description: e.target.value })}
                  placeholder="Részletes leírás (Főzés módban jelenik meg)..."
                />

                {namedIngredients.length > 0 && (
                  <div className="dep-picker-row">
                    <span className="dep-label">Hozzávalók:</span>
                    <div className="dep-chips">
                      {namedIngredients.map((ing) => {
                        const link = selectedByKey.get(ing.key)
                        const isSelected = Boolean(link)
                        const detailKey = `${step.stepNumber}:${ing.key}`
                        const isDetailOpen = expandedDetailKey === detailKey
                        const qtyHint =
                          ing.amount.trim() && ing.unit !== 'IZLES_SZERINT'
                            ? `${ing.amount.trim()} ${UNIT_LABELS[ing.unit]}`
                            : UNIT_LABELS[ing.unit]

                        return (
                          <span key={ing.key} className="step-ing-chip-group">
                            <button
                              type="button"
                              className={`dep-chip ${isSelected ? 'dep-chip-selected' : ''}`}
                              onClick={() => toggleStepIngredient(step.stepNumber, ing.key)}
                              title={`${ing.name.trim()} (${qtyHint})`}
                            >
                              {ing.name.trim()}
                              {link?.amount ? ` (${link.amount} ${UNIT_LABELS[ing.unit]})` : ''}
                            </button>
                            {isSelected && (
                              <button
                                type="button"
                                className={`step-ing-tune-btn ${isDetailOpen || link?.amount || link?.note ? 'active' : ''}`}
                                onClick={() =>
                                  setExpandedDetailKey(isDetailOpen ? null : detailKey)
                                }
                                title="Részmennyiség / megjegyzés ennél a lépésnél"
                                aria-label="Részmennyiség szerkesztése"
                              >
                                <SlidersHorizontal size={11} />
                              </button>
                            )}
                          </span>
                        )
                      })}
                    </div>
                  </div>
                )}

                {step.ingredients.map((link) => {
                  const detailKey = `${step.stepNumber}:${link.ingredientKey}`
                  if (expandedDetailKey !== detailKey) return null
                  const ing = namedIngredients.find((i) => i.key === link.ingredientKey)
                  if (!ing) return null
                  return (
                    <div key={detailKey} className="step-ing-override-row">
                      <span className="muted-sm">
                        <strong>{ing.name.trim()}</strong> ennél a lépésnél:
                      </span>
                      {ing.unit !== 'IZLES_SZERINT' && (
                        <input
                          type="number"
                          step="any"
                          min={0.001}
                          className="step-ing-override-amt"
                          placeholder={`teljes (${ing.amount || '—'})`}
                          value={link.amount}
                          onChange={(e) =>
                            updateStepIngredient(step.stepNumber, link.ingredientKey, {
                              amount: e.target.value,
                            })
                          }
                        />
                      )}
                      {ing.unit !== 'IZLES_SZERINT' && (
                        <span className="unit-lbl">{UNIT_LABELS[ing.unit]}</span>
                      )}
                      <input
                        type="text"
                        maxLength={120}
                        className="step-ing-override-note"
                        placeholder="pl. fele, a tetejére (opcionális)"
                        value={link.note}
                        onChange={(e) =>
                          updateStepIngredient(step.stepNumber, link.ingredientKey, {
                            note: e.target.value,
                          })
                        }
                      />
                    </div>
                  )
                })}

                <div className="dep-picker-row">
                  <span className="dep-label">Előfeltételek:</span>
                  <div className="dep-chips">
                    {steps
                      .filter((other) => other.stepNumber !== step.stepNumber)
                      .map((other) => {
                        const selected = step.dependsOn.includes(other.stepNumber)
                        const blockedByCycle =
                          !selected && wouldCreateCycle(steps, other.stepNumber, step.stepNumber)
                        return (
                          <button
                            key={other.stepNumber}
                            type="button"
                            disabled={blockedByCycle}
                            className={`dep-chip ${selected ? 'dep-chip-selected' : ''}`}
                            onClick={() => toggleDependency(step.stepNumber, other.stepNumber)}
                            title={
                              blockedByCycle
                                ? `Nem függhet a #${other.stepNumber} lépéstől: kört eredményezne`
                                : `#${other.stepNumber}: ${other.title}`
                            }
                          >
                            #{other.stepNumber}
                          </button>
                        )
                      })}
                    {step.dependsOn.length === 0 && (
                      <span className="dep-start-tag">Azonnal kezdhető</span>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
