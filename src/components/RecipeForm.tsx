import { ArrowLeft, Globe, Link2, Lock, Plus, Save, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import {
  invalidateRecipeDetailCache,
  invalidateTaxonomyCountsCache,
  primeRecipeDetailCache,
} from '~/lib/clientCache'
import { stepsToMermaid, type DiagramDirection } from '~/lib/dag'
import { DIFFICULTY_LABELS } from '~/lib/labels'
import type { RecipeCreateUpdateInput } from '~/lib/schemas'
import type { Difficulty, RecipeCategoryRef, RecipeDetailDto, RecipeTagRef } from '~/lib/types'
import { createRecipeFn, updateRecipeFn } from '~/server/recipes.functions'
import { CoverImageUploader } from './CoverImageUploader'
import {
  createEmptyIngredient,
  createIngredientKey,
  IngredientEditorPanel,
  type IngredientDraft,
} from './IngredientEditorPanel'
import { MermaidRenderer } from './MermaidRenderer'
import { StepEditorPanel, type StepDraft } from './StepEditorPanel'

interface SourceDraft {
  key: number
  label: string
  url: string
}

let nextSourceKey = 1

function createEmptySource(): SourceDraft {
  return { key: nextSourceKey++, label: '', url: '' }
}

function normalizeSourceUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) return trimmed
  return `https://${trimmed}`
}

interface RecipeFormProps {
  categories: RecipeCategoryRef[]
  tags: RecipeTagRef[]
  existingRecipe?: RecipeDetailDto
}

function buildInitialDrafts(existingRecipe?: RecipeDetailDto): {
  ingredients: IngredientDraft[]
  steps: StepDraft[]
} {
  if (!existingRecipe || existingRecipe.ingredients.length === 0) {
    return {
      ingredients: [createEmptyIngredient()],
      steps:
        existingRecipe?.steps.map((s) => ({
          stepNumber: s.stepNumber,
          title: s.title,
          description: s.description,
          durationMin: s.durationMin,
          dependsOn: [...s.dependsOn],
          ingredients: [],
        })) ?? [],
    }
  }

  const ingredients: IngredientDraft[] = existingRecipe.ingredients.map((ing) => ({
    key: createIngredientKey(),
    name: ing.name,
    amount: ing.amount != null ? String(ing.amount) : '',
    unit: ing.unit,
    scalable: ing.scalable,
    note: ing.note ?? '',
  }))

  const keyByIngredientId = new Map<number, number>()
  existingRecipe.ingredients.forEach((ing, idx) => {
    keyByIngredientId.set(ing.id, ingredients[idx].key)
  })

  const steps: StepDraft[] = existingRecipe.steps.map((s) => ({
    stepNumber: s.stepNumber,
    title: s.title,
    description: s.description,
    durationMin: s.durationMin,
    dependsOn: [...s.dependsOn],
    ingredients: (s.ingredients ?? [])
      .map((ref) => {
        const key =
          keyByIngredientId.get(ref.ingredientId) ?? ingredients[ref.ingredientIndex]?.key
        if (key == null) return null
        return {
          ingredientKey: key,
          amount: ref.amount != null ? String(ref.amount) : '',
          note: ref.note ?? '',
        }
      })
      .filter((x): x is NonNullable<typeof x> => x != null),
  }))

  return { ingredients, steps }
}

export function RecipeForm({ categories, tags, existingRecipe }: RecipeFormProps) {
  const navigate = useNavigate()
  const router = useRouter()
  const [createdId, setCreatedId] = useState<number | null>(existingRecipe?.id ?? null)
  const isEdit = createdId != null

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [title, setTitle] = useState(existingRecipe?.title ?? '')
  const [description, setDescription] = useState(existingRecipe?.description ?? '')
  const [categoryId, setCategoryId] = useState<number>(
    existingRecipe?.category.id ?? categories[0]?.id ?? 0,
  )
  const [difficulty, setDifficulty] = useState<Difficulty>(existingRecipe?.difficulty ?? 'MEDIUM')
  const [isPrivate, setIsPrivate] = useState<boolean>(existingRecipe?.isPrivate ?? false)
  const [baseServings, setBaseServings] = useState(existingRecipe?.baseServings ?? 4)
  const [prepTimeMin, setPrepTimeMin] = useState(existingRecipe?.prepTimeMin ?? 10)
  const [cookTimeMin, setCookTimeMin] = useState(existingRecipe?.cookTimeMin ?? 20)
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>(
    existingRecipe?.tags.map((t) => t.id) ?? [],
  )
  const [sources, setSources] = useState<SourceDraft[]>(
    () =>
      existingRecipe?.sources.map((src) => ({
        key: nextSourceKey++,
        label: src.label ?? '',
        url: src.url ?? '',
      })) ?? [],
  )

  const initialDrafts = useMemo(() => buildInitialDrafts(existingRecipe), [existingRecipe])
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() => initialDrafts.ingredients)
  const [steps, setSteps] = useState<StepDraft[]>(() => initialDrafts.steps)
  const [direction, setDirection] = useState<DiagramDirection>('TD')

  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(
    existingRecipe?.imageUrl ?? null,
  )
  const [removeExistingImage, setRemoveExistingImage] = useState(false)
  const [newImageFile, setNewImageFile] = useState<File | null>(null)
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (newImagePreview) URL.revokeObjectURL(newImagePreview)
    }
  }, [newImagePreview])

  const mermaidCode = useMemo(() => stepsToMermaid(steps, { direction }), [steps, direction])

  const handleIngredientsChange = (nextIngredients: IngredientDraft[]) => {
    const validKeys = new Set(nextIngredients.map((i) => i.key))
    setIngredients(nextIngredients)
    setSteps((prev) =>
      prev.map((s) => ({
        ...s,
        ingredients: s.ingredients.filter((si) => validKeys.has(si.ingredientKey)),
      })),
    )
  }

  const toggleTag = (tagId: number) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((item) => item !== tagId) : [...prev, tagId],
    )
  }

  const addSource = () => {
    if (sources.length >= 20) return
    setSources((prev) => [...prev, createEmptySource()])
  }

  const updateSource = (key: number, patch: Partial<Omit<SourceDraft, 'key'>>) => {
    setSources((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)))
  }

  const removeSource = (key: number) => {
    setSources((prev) => prev.filter((s) => s.key !== key))
  }

  const handleImageSelect = (file: File) => {
    if (newImagePreview) URL.revokeObjectURL(newImagePreview)
    setNewImageFile(file)
    setNewImagePreview(URL.createObjectURL(file))
    setRemoveExistingImage(false)
    setError(null)
  }

  const clearImageSelection = () => {
    if (newImagePreview) URL.revokeObjectURL(newImagePreview)
    setNewImageFile(null)
    setNewImagePreview(null)
    if (existingImageUrl) setRemoveExistingImage(true)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)

    const cleanedIngredients = ingredients.filter((i) => i.name.trim().length > 0)
    if (cleanedIngredients.length === 0) {
      setError('Adj meg legalább egy hozzávalót!')
      return
    }

    const indexByKey = new Map<number, number>()
    cleanedIngredients.forEach((ing, idx) => indexByKey.set(ing.key, idx))

    const cleanedSources = sources
      .map((s) => ({
        label: s.label.trim() || null,
        url: normalizeSourceUrl(s.url),
      }))
      .filter((s) => s.label != null || s.url != null)

    const payload: RecipeCreateUpdateInput = {
      title: title.trim(),
      description: description.trim(),
      baseServings,
      prepTimeMin,
      cookTimeMin,
      difficulty,
      isPrivate,
      categoryId,
      tagIds: selectedTagIds,
      sources: cleanedSources,
      ingredients: cleanedIngredients.map((ing) => ({
        name: ing.name.trim(),
        amount:
          ing.unit === 'IZLES_SZERINT' || ing.amount.trim() === ''
            ? null
            : Number(ing.amount.replace(',', '.')),
        unit: ing.unit,
        scalable: ing.unit === 'IZLES_SZERINT' ? false : ing.scalable,
        note: ing.note.trim() || null,
      })),
      steps: steps.map((s) => ({
        stepNumber: s.stepNumber,
        title: s.title.trim(),
        description: s.description.trim(),
        durationMin: s.durationMin,
        dependsOn: s.dependsOn,
        ingredients: s.ingredients
          .map((si) => {
            const idx = indexByKey.get(si.ingredientKey)
            if (idx == null) return null
            const rawAmt = si.amount.trim()
            const parsedAmt = rawAmt ? Number(rawAmt.replace(',', '.')) : null
            return {
              ingredientIndex: idx,
              amount: parsedAmt != null && Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : null,
              note: si.note.trim() || null,
            }
          })
          .filter((x): x is NonNullable<typeof x> => x != null),
      })),
    }

    setSaving(true)
    try {
      let saved: RecipeDetailDto
      if (createdId != null) {
        saved = await updateRecipeFn({ data: { id: createdId, payload } })
      } else {
        saved = await createRecipeFn({ data: payload })
        setCreatedId(saved.id)
      }

      let imageChanged = false
      if (newImageFile) {
        const formData = new FormData()
        formData.append('file', newImageFile)
        const uploadRes = await fetch(`/api/recipes/${saved.id}/image`, {
          method: 'POST',
          body: formData,
        })
        if (!uploadRes.ok) {
          const body = (await uploadRes.json().catch(() => ({}))) as { detail?: string }
          throw new Error(body.detail ?? 'A borítókép feltöltése sikertelen.')
        }
        imageChanged = true
      } else if (isEdit && removeExistingImage && existingImageUrl) {
        const delRes = await fetch(`/api/recipes/${saved.id}/image`, { method: 'DELETE' })
        if (!delRes.ok) {
          throw new Error('A borítókép törlése sikertelen.')
        }
        setExistingImageUrl(null)
        imageChanged = true
      }

      if (imageChanged) {
        invalidateRecipeDetailCache(saved.id)
      } else {
        primeRecipeDetailCache(saved)
      }
      invalidateTaxonomyCountsCache()
      await router.invalidate()
      await navigate({ to: '/recipes/$id', params: { id: String(saved.id) } })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült elmenteni a receptet.')
    } finally {
      setSaving(false)
    }
  }

  const displayedPreview = newImagePreview ?? (!removeExistingImage ? existingImageUrl : null)

  return (
    <form className="page-stack" onSubmit={(e) => void handleSubmit(e)}>
      <div className="page-head">
        <div>
          {existingRecipe ? (
            <Link to="/recipes/$id" params={{ id: String(existingRecipe.id) }} className="back-link">
              <ArrowLeft size={15} /> Vissza a recepthez
            </Link>
          ) : (
            <Link to="/" className="back-link">
              <ArrowLeft size={15} /> Vissza a receptekhez
            </Link>
          )}
          <h1 style={{ marginTop: 6 }}>
            {existingRecipe ? 'Recept szerkesztése' : 'Új recept létrehozása'}
          </h1>
        </div>

        <button type="submit" className="btn btn-primary" disabled={saving}>
          <Save size={15} /> {saving ? 'Mentés...' : 'Recept mentése'}
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <section className="card form-stack">
        <h2 className="section-title">Alapadatok</h2>

        <div className="form-grid-2">
          <label className="field">
            <span>Recept neve *</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="pl. Carbonara spagetti"
            />
          </label>

          <label className="field">
            <span>Kategória *</span>
            <select
              required
              value={categoryId}
              onChange={(e) => setCategoryId(Number(e.target.value))}
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="field">
          <span>Rövid leírás</span>
          <textarea
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Milyen ez az étel? Mi a titka?"
          />
        </label>

        <div className="privacy-toggle-box">
          <div>
            <strong>Láthatóság</strong>
            <p className="muted-sm">
              {isPrivate
                ? 'Privát recept — csak te (és az adminisztrátorok) láthatod. Nem jelenik meg a toplistában vagy mások keresésében.'
                : 'Nyilvános recept — bárki megtekintheti, csillagozhatja és lemásolhatja.'}
            </p>
          </div>
          <div className="segmented-control" role="radiogroup" aria-label="Recept láthatósága">
            <button
              type="button"
              className={!isPrivate ? 'seg-active' : ''}
              onClick={() => setIsPrivate(false)}
            >
              <Globe size={14} /> Nyilvános
            </button>
            <button
              type="button"
              className={isPrivate ? 'seg-active' : ''}
              onClick={() => setIsPrivate(true)}
            >
              <Lock size={14} /> Privát
            </button>
          </div>
        </div>

        <div className="form-grid-4">
          <label className="field">
            <span>Alap adagszám *</span>
            <input
              type="number"
              required
              min={1}
              max={99}
              value={baseServings}
              onChange={(e) => setBaseServings(Math.max(1, Number(e.target.value) || 1))}
            />
          </label>

          <label className="field">
            <span>Előkészítés (perc)</span>
            <input
              type="number"
              required
              min={0}
              max={1440}
              value={prepTimeMin}
              onChange={(e) => setPrepTimeMin(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>

          <label className="field">
            <span>Főzés / sütés (perc)</span>
            <input
              type="number"
              required
              min={0}
              max={1440}
              value={cookTimeMin}
              onChange={(e) => setCookTimeMin(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>

          <label className="field">
            <span>Nehézség</span>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as Difficulty)}
            >
              {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((d) => (
                <option key={d} value={d}>
                  {DIFFICULTY_LABELS[d]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span>Címkék</span>
          <div className="tag-chip-list">
            {tags.map((tag) => {
              const selected = selectedTagIds.includes(tag.id)
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`filter-chip ${selected ? 'selected' : ''}`}
                  onClick={() => toggleTag(tag.id)}
                >
                  #{tag.name}
                </button>
              )
            })}
          </div>
        </div>

        <div className="field">
          <div className="source-editor-header">
            <div>
              <span className="source-editor-label">
                <Link2 size={14} /> Források
              </span>
              <p className="muted-sm">
                Weboldal, videó vagy szakácskönyv — több forrást is megadhatsz.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={sources.length >= 20}
              onClick={addSource}
            >
              <Plus size={14} /> Forrás
            </button>
          </div>

          {sources.length > 0 && (
            <div className="source-editor-list">
              {sources.map((src) => (
                <div key={src.key} className="source-editor-row">
                  <input
                    type="text"
                    maxLength={2048}
                    placeholder="Link (pl. https://nosalty.hu/...)"
                    aria-label="Forrás linkje"
                    value={src.url}
                    onChange={(e) => updateSource(src.key, { url: e.target.value })}
                  />
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Megnevezés (opcionális, pl. NoSalty, Nagymama receptje)"
                    aria-label="Forrás megnevezése"
                    value={src.label}
                    onChange={(e) => updateSource(src.key, { label: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm icon-only-btn"
                    title="Forrás eltávolítása"
                    aria-label="Forrás eltávolítása"
                    onClick={() => removeSource(src.key)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <CoverImageUploader
          previewUrl={displayedPreview}
          onFileSelect={handleImageSelect}
          onRemove={clearImageSelection}
          onError={setError}
        />
      </section>

      <IngredientEditorPanel
        ingredients={ingredients}
        onIngredientsChange={handleIngredientsChange}
      />

      <section className="card form-stack">
        <div className="cook-toolbar">
          <div>
            <h2 className="section-title">Elkészítési lépések &amp; Folyamatábra (DAG)</h2>
            <p className="muted-sm">
              Ha lépéseket adsz meg, a recept oldalán interaktív Főzés mód, időzítők,
              hozzávaló-hivatkozások és folyamatábra is elérhető lesz.
            </p>
          </div>
          <div className="segmented-control">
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

        <div className="cook-split-grid">
          <StepEditorPanel
            steps={steps}
            ingredients={ingredients}
            onStepsChange={setSteps}
          />
          <MermaidRenderer
            code={mermaidCode}
            title="Élő folyamatábra előnézet"
            emptyMessage="Adj hozzá lépéseket bal oldalon, és itt automatikusan megjelenik a folyamatábra."
          />
        </div>
      </section>

      <div className="form-footer-actions">
        {existingRecipe ? (
          <Link to="/recipes/$id" params={{ id: String(existingRecipe.id) }} className="btn btn-outline">
            Mégse
          </Link>
        ) : (
          <Link to="/" className="btn btn-outline">
            Mégse
          </Link>
        )}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          <Save size={15} /> {saving ? 'Mentés...' : 'Recept mentése'}
        </button>
      </div>
    </form>
  )
}
