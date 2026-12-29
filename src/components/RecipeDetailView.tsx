import {
  Clock,
  GitFork,
  Globe,
  Lock,
  Pencil,
  Star,
  Trash2,
  User as UserIcon,
  UtensilsCrossed,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { DIFFICULTY_LABELS, formatDateHu, formatDuration } from '~/lib/labels'
import { scaleIngredients } from '~/lib/portionCalculator'
import type { RecipeDetailDto } from '~/lib/types'
import {
  deleteRecipeFn,
  forkRecipeFn,
  setRecipePrivacyFn,
  toggleStarFn,
} from '~/server/recipes.functions'
import { useAuth } from './AuthProvider'
import { CookModePanel } from './CookModePanel'
import { PortionCalculator } from './PortionCalculator'
import { ShoppingListModal } from './ShoppingListModal'

interface RecipeDetailViewProps {
  recipe: RecipeDetailDto
  onRecipeUpdated?: (updated: RecipeDetailDto) => void
  onRecipeDeleted?: () => void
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

  useEffect(() => {
    setTargetServings(recipe.baseServings)
    setActionError(null)
  }, [recipe.id, recipe.baseServings])

  const scaledIngredients = useMemo(
    () => scaleIngredients(recipe.ingredients, recipe.baseServings, targetServings),
    [recipe.ingredients, recipe.baseServings, targetServings],
  )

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
      onRecipeUpdated?.({
        ...recipe,
        starredByMe: data.starred,
        starCount: data.starCount,
      })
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
      />

      {recipe.steps.length > 0 ? (
        <CookModePanel recipeId={recipe.id} recipeTitle={recipe.title} steps={recipe.steps} />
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
