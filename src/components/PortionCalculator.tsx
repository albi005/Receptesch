import { CheckCircle2, Minus, Plus, RotateCcw, ShoppingCart, Sparkles, X } from 'lucide-react'
import type { ScaledIngredient } from '~/lib/portionCalculator'

export interface IngredientStepUsage {
  stepNumber: number
  stepTitle: string
  amountLabel: string | null
  note: string | null
  isAuto: boolean
  isDone: boolean
}

interface PortionCalculatorProps {
  baseServings: number
  targetServings: number
  onChangeTarget: (next: number) => void
  ingredients: ScaledIngredient[]
  onOpenShoppingList: () => void
  stepUsageByIngredient?: Map<number, IngredientStepUsage[]>
  focusedIngredientId?: number | null
  hoveredIngredientId?: number | null
  pulseIngredientId?: number | null
  onSelectIngredient?: (ingredientId: number | null) => void
  onHoverIngredient?: (ingredientId: number | null) => void
  onJumpToStep?: (stepNumber: number, ingredientId: number) => void
}

export function PortionCalculator({
  baseServings,
  targetServings,
  onChangeTarget,
  ingredients,
  onOpenShoppingList,
  stepUsageByIngredient,
  focusedIngredientId = null,
  hoveredIngredientId = null,
  pulseIngredientId = null,
  onSelectIngredient,
  onHoverIngredient,
  onJumpToStep,
}: PortionCalculatorProps) {
  const isModified = targetServings !== baseServings

  const setClamped = (value: number) => {
    const safe = Math.max(1, Math.min(99, Math.round(value) || 1))
    onChangeTarget(safe)
  }

  const focusedIngredient =
    focusedIngredientId != null
      ? ingredients.find((i) => i.id === focusedIngredientId) ?? null
      : null

  return (
    <section className="card">
      <div className="card-header-row">
        <div>
          <h2 className="section-title">Hozzávalók &amp; Adag kalkulátor</h2>
          <p className="muted-sm">
            Alaprecept: <strong>{baseServings} adag</strong>
            {isModified && (
              <>
                {' '}
                → átszámolva <strong>{targetServings} adagra</strong>
              </>
            )}
          </p>
        </div>

        <button type="button" className="btn btn-outline btn-sm" onClick={onOpenShoppingList}>
          <ShoppingCart size={15} /> Bevásárlólista
        </button>
      </div>

      <div className="portion-bar">
        <span className="portion-label">Hány főre főzöl?</span>
        <div className="portion-stepper">
          <button
            type="button"
            className="icon-btn"
            disabled={targetServings <= 1}
            onClick={() => setClamped(targetServings - 1)}
            aria-label="Kevesebb adag"
          >
            <Minus size={15} />
          </button>
          <input
            type="number"
            min={1}
            max={99}
            className="portion-input"
            value={targetServings}
            onChange={(e) => setClamped(Number(e.target.value))}
            aria-label="Cél adagszám"
          />
          <button
            type="button"
            className="icon-btn"
            disabled={targetServings >= 99}
            onClick={() => setClamped(targetServings + 1)}
            aria-label="Több adag"
          >
            <Plus size={15} />
          </button>
          <span className="portion-unit">adag</span>
        </div>

        {isModified && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onChangeTarget(baseServings)}
          >
            <RotateCcw size={13} /> Alap ({baseServings})
          </button>
        )}
      </div>

      {focusedIngredient && onSelectIngredient && (
        <div className="ing-focus-banner">
          <span>
            Kiemelve a lépésekben: <strong>{focusedIngredient.name}</strong>
          </span>
          <button
            type="button"
            className="btn-xs"
            onClick={() => onSelectIngredient(null)}
            title="Kiemelés törlése"
          >
            <X size={12} /> Törlés
          </button>
        </div>
      )}

      <ul className="ingredient-list">
        {ingredients.map((item) => {
          const usages = stepUsageByIngredient?.get(item.id) ?? []
          const isFocused = focusedIngredientId === item.id
          const isHovered = hoveredIngredientId === item.id
          const isPulsing = pulseIngredientId === item.id
          const allUsagesDone = usages.length > 0 && usages.every((u) => u.isDone)

          const rowClasses = [
            'ingredient-row',
            usages.length > 0 ? 'ingredient-row-linked' : '',
            isFocused ? 'ingredient-row-focused' : '',
            isHovered ? 'ingredient-row-hovered' : '',
            isPulsing ? 'ingredient-row-pulse' : '',
            allUsagesDone ? 'ingredient-row-used' : '',
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <li
              key={item.id}
              id={`ingredient-row-${item.id}`}
              className={rowClasses}
              onMouseEnter={() => onHoverIngredient?.(item.id)}
              onMouseLeave={() => onHoverIngredient?.(null)}
              onClick={() => {
                if (!onSelectIngredient || usages.length === 0) return
                onSelectIngredient(isFocused ? null : item.id)
              }}
            >
              <div className="ingredient-qty">
                {item.formattedAmount ? (
                  <>
                    <strong>{item.formattedAmount}</strong> {item.unitLabel}
                  </>
                ) : (
                  <span className="muted-sm">{item.unitLabel}</span>
                )}
              </div>
              <div className="ingredient-name-wrap">
                <div className="ingredient-name">
                  <span>{item.name}</span>
                  {item.note && <span className="ingredient-note">({item.note})</span>}
                  {!item.scalable && <span className="badge-subtle">nem skálázódik</span>}
                  {allUsagesDone && (
                    <span className="ing-used-badge" title="Minden kapcsolódó lépés kész">
                      <CheckCircle2 size={11} /> Felhasználva
                    </span>
                  )}
                </div>

                {usages.length > 0 && (
                  <div className="ing-step-links" aria-label="Használva ezekben a lépésekben">
                    {usages.map((usage) => (
                      <button
                        key={usage.stepNumber}
                        type="button"
                        className={[
                          'ing-step-badge',
                          usage.isAuto ? 'ing-step-badge-auto' : '',
                          usage.isDone ? 'ing-step-badge-done' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={(e) => {
                          e.stopPropagation()
                          onJumpToStep?.(usage.stepNumber, item.id)
                        }}
                        title={`Ugrás: #${usage.stepNumber}. ${usage.stepTitle}${
                          usage.amountLabel ? ` (${usage.amountLabel})` : ''
                        }${usage.note ? ` — ${usage.note}` : ''}${
                          usage.isAuto ? ' (automatikusan felismerve)' : ''
                        }`}
                      >
                        {usage.isAuto && <Sparkles size={10} aria-hidden="true" />}#{usage.stepNumber}
                        {usage.amountLabel && (
                          <span className="ing-step-badge-amt">· {usage.amountLabel}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
