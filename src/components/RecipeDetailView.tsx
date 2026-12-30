import {
  BookOpen,
  Clock,
  ExternalLink,
  GitFork,
  Globe,
  Link2,
  Lock,
  Pencil,
  Star,
  Trash2,
  User as UserIcon,
  UtensilsCrossed,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  invalidateRecipeDetailCache,
  invalidateTaxonomyCountsCache,
  primeRecipeDetailCache,
} from '~/lib/clientCache'
import { findMentionedIngredients } from '~/lib/ingredientLinker'
import {
  DIFFICULTY_LABELS,
  formatDateHu,
  formatDuration,
  formatSourceHost,
  formatSourceUrlLabel,
} from '~/lib/labels'
import {
  formatScaledStepIngredientAmount,
  scaleIngredients,
} from '~/lib/portionCalculator'
import type { RecipeDetailDto } from '~/lib/types'
import {
  deleteRecipeFn,
  forkRecipeFn,
  setRecipePrivacyFn,
  toggleStarFn,
} from '~/server/recipes.functions'
import { useAuth } from './AuthProvider'
import { CookModePanel, type ResolvedStepIngredient } from './CookModePanel'
import { PortionCalculator, type IngredientStepUsage } from './PortionCalculator'
import { ShoppingListModal } from './ShoppingListModal'

interface RecipeDetailViewProps {
  recipe: RecipeDetailDto
  onRecipeUpdated?: (updated: RecipeDetailDto) => void
  onRecipeDeleted?: () => void
}

function loadSavedProgress(recipeId: number, validNumbers: Set<number>): Set<number> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(`receptesch:cook:${recipeId}`)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((n): n is number => typeof n === 'number' && validNumbers.has(n)))
  } catch {
    return new Set()
  }
}

export function RecipeDetailView({
  recipe,
  onRecipeUpdated,
  onRecipeDeleted,
}: RecipeDetailViewProps) {
  const { user, isAdmin } = useAuth()
  const navigate = useNavigate()

  const [targetServings, setTargetServings] = useState(recipe.baseServings)
  const [shoppingOpen, setShoppingOpen] = useState(false)
  const [starBusy, setStarBusy] = useState(false)
  const [forkBusy, setForkBusy] = useState(false)
  const [privacyBusy, setPrivacyBusy] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // Cook progress (shared with PortionCalculator to show "Felhasználva" badges)
  const validStepNumbers = useMemo(
    () => new Set(recipe.steps.map((s) => s.stepNumber)),
    [recipe.steps],
  )
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(() => new Set())
  const [cookHydrated, setCookHydrated] = useState(false)

  // Bidirectional ingredient <-> step focus/hover/pulse state
  const [focusedIngredientId, setFocusedIngredientId] = useState<number | null>(null)
  const [hoveredIngredientId, setHoveredIngredientId] = useState<number | null>(null)
  const [pulseIngredientId, setPulseIngredientId] = useState<number | null>(null)
  const [pulseStepNumber, setPulseStepNumber] = useState<number | null>(null)
  const pulseTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setTargetServings(recipe.baseServings)
    setActionError(null)
    setFocusedIngredientId(null)
    setHoveredIngredientId(null)
  }, [recipe.id, recipe.baseServings])

  useEffect(() => {
    setCompletedSteps(loadSavedProgress(recipe.id, validStepNumbers))
    setCookHydrated(true)
  }, [recipe.id, validStepNumbers])

  useEffect(() => {
    if (!cookHydrated) return
    try {
      window.localStorage.setItem(
        `receptesch:cook:${recipe.id}`,
        JSON.stringify(Array.from(completedSteps)),
      )
    } catch {
      // Ignore storage quota issues
    }
  }, [cookHydrated, recipe.id, completedSteps])

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current != null) window.clearTimeout(pulseTimerRef.current)
    }
  }, [])

  const toggleStep = useCallback((stepNumber: number) => {
    setCompletedSteps((prev) => {
      const next = new Set(prev)
      if (next.has(stepNumber)) next.delete(stepNumber)
      else next.add(stepNumber)
      return next
    })
  }, [])

  const resetProgress = useCallback(() => {
    setCompletedSteps(new Set())
  }, [])

  const scaledIngredients = useMemo(
    () => scaleIngredients(recipe.ingredients, recipe.baseServings, targetServings),
    [recipe.ingredients, recipe.baseServings, targetServings],
  )

  const scaledById = useMemo(
    () => new Map(scaledIngredients.map((ing) => [ing.id, ing])),
    [scaledIngredients],
  )

  // Resolve step -> ingredients (explicit DB links first, Hungarian auto-detection fallback)
  const resolvedStepIngredients = useMemo(() => {
    const map = new Map<number, ResolvedStepIngredient[]>()
    const ingInputs = recipe.ingredients.map((i) => ({ id: i.id, name: i.name }))

    for (const step of recipe.steps) {
      if (step.ingredients && step.ingredients.length > 0) {
        const list: ResolvedStepIngredient[] = []
        for (const ref of step.ingredients) {
          const scaled = scaledById.get(ref.ingredientId)
          if (!scaled) continue
          const amountLabel = formatScaledStepIngredientAmount(
            scaled,
            ref.amount,
            recipe.baseServings,
            targetServings,
          )
          list.push({
            ingredient: scaled,
            amountLabel,
            isPartial: ref.amount != null,
            note: ref.note,
            isAuto: false,
          })
        }
        map.set(step.stepNumber, list)
      } else {
        const mentionedIds = findMentionedIngredients(
          `${step.title} ${step.description}`,
          ingInputs,
        )
        const list: ResolvedStepIngredient[] = []
        for (const ingId of mentionedIds) {
          const scaled = scaledById.get(ingId)
          if (!scaled) continue
          const amountLabel = formatScaledStepIngredientAmount(
            scaled,
            null,
            recipe.baseServings,
            targetServings,
          )
          list.push({
            ingredient: scaled,
            amountLabel,
            isPartial: false,
            note: null,
            isAuto: true,
          })
        }
        map.set(step.stepNumber, list)
      }
    }
    return map
  }, [recipe.steps, recipe.ingredients, recipe.baseServings, targetServings, scaledById])

  // Reverse map: ingredient -> steps using it
  const stepUsageByIngredient = useMemo(() => {
    const map = new Map<number, IngredientStepUsage[]>()
    for (const step of recipe.steps) {
      const ings = resolvedStepIngredients.get(step.stepNumber) ?? []
      const isDone = completedSteps.has(step.stepNumber)
      for (const si of ings) {
        const list = map.get(si.ingredient.id) ?? []
        list.push({
          stepNumber: step.stepNumber,
          stepTitle: step.title,
          amountLabel: si.isPartial ? si.amountLabel : null,
          note: si.note,
          isAuto: si.isAuto,
          isDone,
        })
        map.set(si.ingredient.id, list)
      }
    }
    return map
  }, [recipe.steps, resolvedStepIngredients, completedSteps])

  const handleJumpToIngredient = useCallback((ingredientId: number) => {
    setFocusedIngredientId(ingredientId)
    setPulseIngredientId(ingredientId)
    const el = document.getElementById(`ingredient-row-${ingredientId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    if (pulseTimerRef.current != null) window.clearTimeout(pulseTimerRef.current)
    pulseTimerRef.current = window.setTimeout(() => {
      setPulseIngredientId(null)
    }, 1600)
  }, [])

  const handleJumpToStep = useCallback((stepNumber: number, ingredientId: number) => {
    setFocusedIngredientId(ingredientId)
    setPulseStepNumber(stepNumber)
    const el = document.getElementById(`cook-step-${stepNumber}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    if (pulseTimerRef.current != null) window.clearTimeout(pulseTimerRef.current)
    pulseTimerRef.current = window.setTimeout(() => {
      setPulseStepNumber(null)
    }, 1600)
  }, [])

  const canModify = Boolean(user && (isAdmin || user.id === recipe.author.id))

  const handleToggleStar = async () => {
    if (!user) {
      await navigate({ to: '/login', search: { returnTo: `/recipes/${recipe.id}` } })
      return
    }
    setStarBusy(true)
    setActionError(null)
    try {
      const data = await toggleStarFn({ data: { id: recipe.id, star: !recipe.starredByMe } })
      const updated = {
        ...recipe,
        starredByMe: data.starred,
        starCount: data.starCount,
      }
      primeRecipeDetailCache(updated)
      onRecipeUpdated?.(updated)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nem sikerült módosítani a csillagozást.')
    } finally {
      setStarBusy(false)
    }
  }

  const handleTogglePrivacy = async () => {
    if (!canModify) return
    setPrivacyBusy(true)
    setActionError(null)
    try {
      const updated = await setRecipePrivacyFn({
        data: { id: recipe.id, isPrivate: !recipe.isPrivate },
      })
      primeRecipeDetailCache(updated)
      invalidateTaxonomyCountsCache()
      onRecipeUpdated?.(updated)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nem sikerült módosítani a láthatóságot.')
    } finally {
      setPrivacyBusy(false)
    }
  }

  const handleFork = async () => {
    if (!user) {
      await navigate({ to: '/login', search: { returnTo: `/recipes/${recipe.id}` } })
      return
    }
    setForkBusy(true)
    setActionError(null)
    try {
      const forked = await forkRecipeFn({ data: { id: recipe.id } })
      primeRecipeDetailCache(forked)
      invalidateTaxonomyCountsCache()
      await navigate({ to: '/recipes/$id/edit', params: { id: String(forked.id) } })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nem sikerült lemásolni a receptet.')
    } finally {
      setForkBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm(`Biztosan törlöd a(z) "${recipe.title}" receptet?`)) return
    setDeleteBusy(true)
    setActionError(null)
    try {
      await deleteRecipeFn({ data: { id: recipe.id } })
      invalidateRecipeDetailCache(recipe.id)
      invalidateTaxonomyCountsCache()
      if (onRecipeDeleted) {
        onRecipeDeleted()
      } else {
        await navigate({ to: '/' })
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nem sikerült törölni a receptet.')
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <div className="detail-stack">
      {actionError && <div className="alert alert-error">{actionError}</div>}

      <section className="card hero-card">
        <div className="hero-media">
          {recipe.imageUrl ? (
            <img src={recipe.imageUrl} alt={recipe.title} />
          ) : (
            <div className="recipe-card-placeholder hero-placeholder">
              <UtensilsCrossed size={44} />
              <span>{recipe.category.name}</span>
            </div>
          )}
        </div>

        <div className="hero-content">
          <div className="hero-badges">
            <span className="pill pill-accent">{recipe.category.name}</span>
            <span className={`diff-pill diff-${recipe.difficulty.toLowerCase()}`}>
              {DIFFICULTY_LABELS[recipe.difficulty]}
            </span>
            {recipe.isPrivate && (
              <span className="pill pill-private">
                <Lock size={12} /> Privát recept
              </span>
            )}
          </div>

          <h1 className="hero-title">{recipe.title}</h1>

          {recipe.forkedFrom && (
            <div className="fork-banner">
              <GitFork size={14} />
              <span>
                Eredeti recept:{' '}
                <Link to="/recipes/$id" params={{ id: String(recipe.forkedFrom.id) }}>
                  {recipe.forkedFrom.title}
                </Link>{' '}
                ({recipe.forkedFrom.authorDisplayName})
              </span>
            </div>
          )}

          {recipe.description && <p className="hero-desc">{recipe.description}</p>}

          <div className="hero-stats">
            <div className="stat-box">
              <Clock size={16} />
              <div>
                <small>Előkészítés</small>
                <strong>{formatDuration(recipe.prepTimeMin)}</strong>
              </div>
            </div>
            <div className="stat-box">
              <Clock size={16} />
              <div>
                <small>Főzés / sütés</small>
                <strong>{formatDuration(recipe.cookTimeMin)}</strong>
              </div>
            </div>
            <div className="stat-box">
              <Clock size={16} />
              <div>
                <small>Összesen</small>
                <strong>{formatDuration(recipe.totalTimeMin)}</strong>
              </div>
            </div>
          </div>

          {recipe.tags.length > 0 && (
            <div className="tag-row">
              {recipe.tags.map((tag) => (
                <span key={tag.id} className="tag-chip">
                  #{tag.name}
                </span>
              ))}
            </div>
          )}

          {recipe.sources.length > 0 && (
            <div className="hero-sources">
              <span className="hero-sources-label">
                <Link2 size={13} />
                {recipe.sources.length === 1 ? 'Forrás:' : 'Források:'}
              </span>
              <div className="hero-sources-list">
                {recipe.sources.map((src) => {
                  if (src.url) {
                    const host = formatSourceHost(src.url)
                    const text = src.label || formatSourceUrlLabel(src.url)
                    const showHost =
                      Boolean(src.label && host) &&
                      !src.label!.toLowerCase().includes(host!.toLowerCase())
                    return (
                      <a
                        key={src.id}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="source-chip source-chip-link"
                        title={src.url}
                      >
                        <ExternalLink size={12} />
                        <span>{text}</span>
                        {showHost && <span className="source-chip-host">({host})</span>}
                      </a>
                    )
                  }
                  return (
                    <span key={src.id} className="source-chip">
                      <BookOpen size={12} />
                      <span>{src.label}</span>
                    </span>
                  )
                })}
              </div>
            </div>
          )}

          <div className="hero-author">
            <UserIcon size={14} />
            <span>
              <strong>{recipe.author.displayName}</strong> (@{recipe.author.username}) ·{' '}
              {formatDateHu(recipe.createdAt)}
            </span>
          </div>

          <div className="hero-actions">
            <button
              type="button"
              className={`btn ${recipe.starredByMe ? 'btn-primary' : 'btn-outline'}`}
              disabled={starBusy}
              onClick={() => void handleToggleStar()}
            >
              <Star size={15} fill={recipe.starredByMe ? 'currentColor' : 'none'} />
              {recipe.starredByMe ? 'Csillagozva' : 'Csillagozás'} ({recipe.starCount})
            </button>

            {user && (
              <button
                type="button"
                className="btn btn-outline"
                disabled={forkBusy}
                onClick={() => void handleFork()}
              >
                <GitFork size={15} /> {forkBusy ? 'Másolás...' : 'Saját verzió készítése'}
              </button>
            )}

            {canModify && (
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={privacyBusy}
                  onClick={() => void handleTogglePrivacy()}
                  title={recipe.isPrivate ? 'Közzététel mindenki számára' : 'Beállítás privátra'}
                >
                  {recipe.isPrivate ? <Globe size={15} /> : <Lock size={15} />}
                  {recipe.isPrivate ? 'Legyen nyilvános' : 'Legyen privát'}
                </button>
                <Link
                  to="/recipes/$id/edit"
                  params={{ id: String(recipe.id) }}
                  className="btn btn-outline"
                >
                  <Pencil size={15} /> Szerkesztés
                </Link>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={deleteBusy}
                  onClick={() => void handleDelete()}
                >
                  <Trash2 size={15} /> {deleteBusy ? 'Törlés...' : 'Törlés'}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <PortionCalculator
        baseServings={recipe.baseServings}
        targetServings={targetServings}
        onChangeTarget={setTargetServings}
        ingredients={scaledIngredients}
        onOpenShoppingList={() => setShoppingOpen(true)}
        stepUsageByIngredient={stepUsageByIngredient}
        focusedIngredientId={focusedIngredientId}
        hoveredIngredientId={hoveredIngredientId}
        pulseIngredientId={pulseIngredientId}
        onSelectIngredient={setFocusedIngredientId}
        onHoverIngredient={setHoveredIngredientId}
        onJumpToStep={handleJumpToStep}
      />

      {recipe.steps.length > 0 ? (
        <CookModePanel
          recipeId={recipe.id}
          recipeTitle={recipe.title}
          steps={recipe.steps}
          completedSteps={completedSteps}
          onToggleStep={toggleStep}
          onResetProgress={resetProgress}
          resolvedStepIngredients={resolvedStepIngredients}
          focusedIngredientId={focusedIngredientId}
          hoveredIngredientId={hoveredIngredientId}
          pulseStepNumber={pulseStepNumber}
          onHoverIngredient={setHoveredIngredientId}
          onJumpToIngredient={handleJumpToIngredient}
        />
      ) : (
        <section className="card">
          <h2 className="section-title">Elkészítés lépései</h2>
          <p className="muted-sm">
            Ehhez a recepthez még nem adtak meg részletes lépéseket vagy folyamatábrát.
          </p>
        </section>
      )}

      {shoppingOpen && (
        <ShoppingListModal
          recipeTitle={recipe.title}
          targetServings={targetServings}
          ingredients={scaledIngredients}
          onClose={() => setShoppingOpen(false)}
        />
      )}
    </div>
  )
}
