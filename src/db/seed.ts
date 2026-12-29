import { db, categories, tags, users, recipes, recipeTags, recipeIngredients, recipeSteps, recipeStepDependencies, recipeStepIngredients } from './index'

const INITIAL_CATEGORIES = [
  { name: 'Leves', slug: 'leves' },
  { name: 'Főétel', slug: 'foetel' },
  { name: 'Desszert', slug: 'desszert' },
  { name: 'Ital', slug: 'ital' },
  { name: 'Előétel', slug: 'eloetel' },
  { name: 'Köret', slug: 'koret' },
  { name: 'Saláta', slug: 'salata' },
  { name: 'Péksütemény', slug: 'peksutemeny' },
  { name: 'Egyéb', slug: 'egyeb' },
]

const INITIAL_TAGS = [
  { name: 'Vegán', slug: 'vegan' },
  { name: 'Vegetáriánus', slug: 'vegetarianus' },
  { name: 'Gluténmentes', slug: 'glutenmentes' },
  { name: 'Laktózmentes', slug: 'laktozmentes' },
  { name: 'Gyors', slug: 'gyors' },
  { name: 'Olcsó', slug: 'olcso' },
  { name: 'Csípős', slug: 'csipos' },
  { name: 'Kolesz-barát', slug: 'kolesz-barat' },
  { name: 'Egészséges', slug: 'egeszseges' },
]

export async function seedTaxonomy() {
  await db.insert(categories).values(INITIAL_CATEGORIES).onConflictDoNothing()
  await db.insert(tags).values(INITIAL_TAGS).onConflictDoNothing()
}

export async function seedDevSampleData() {
  await seedTaxonomy()
  const existingRecipes = await db.select({ id: recipes.id }).from(recipes).limit(1)
  if (existingRecipes.length > 0) return

  const [chef] = await db
    .insert(users)
    .values({
      externalId: 'dev-chef-1',
      username: 'koli_sef',
      displayName: 'Koli Séf',
      email: 'koli.sef@example.com',
      role: 'ADMIN',
      enabled: true,
    })
    .onConflictDoNothing()
    .returning()

  const author =
    chef ?? (await db.select().from(users).limit(1))[0]
  if (!author) return

  const allCats = await db.select().from(categories)
  const allTags = await db.select().from(tags)
  const catBySlug = new Map(allCats.map((c) => [c.slug, c.id]))
  const tagBySlug = new Map(allTags.map((t) => [t.slug, t.id]))

  const mainCourseId = catBySlug.get('foetel') ?? allCats[0].id
  const dessertId = catBySlug.get('desszert') ?? allCats[0].id

  const [carbonara] = await db
    .insert(recipes)
    .values({
      title: 'Koleszos Carbonara spagetti',
      description: 'Krémes, tejszínmentes olasz klasszikus 20 perc alatt — csak tojás, sajt, szalonna és bors.',
      baseServings: 2,
      prepTimeMin: 5,
      cookTimeMin: 15,
      difficulty: 'EASY',
      isPrivate: false,
      categoryId: mainCourseId,
      authorId: author.id,
    })
    .returning()

  const carbonaraTags = ['gyors', 'kolesz-barat'].map((s) => tagBySlug.get(s)).filter((id): id is number => id != null)
  if (carbonaraTags.length > 0) {
    await db.insert(recipeTags).values(carbonaraTags.map((tagId) => ({ recipeId: carbonara.id, tagId }))).onConflictDoNothing()
  }

  const insertedIngs = await db
    .insert(recipeIngredients)
    .values([
      { recipeId: carbonara.id, sortOrder: 0, name: 'Spagetti tészta', amount: '200', unit: 'G', scalable: true },
      { recipeId: carbonara.id, sortOrder: 1, name: 'Bacon vagy guanciale', amount: '120', unit: 'G', scalable: true },
      { recipeId: carbonara.id, sortOrder: 2, name: 'Tojássárgája', amount: '3', unit: 'DB', scalable: true },
      { recipeId: carbonara.id, sortOrder: 3, name: 'Reszelt parmezán / pecorino', amount: '60', unit: 'G', scalable: true },
      { recipeId: carbonara.id, sortOrder: 4, name: 'Frissen őrölt fekete bors', amount: null, unit: 'IZLES_SZERINT', scalable: false },
    ])
    .returning()

  const ingByOrder = new Map(insertedIngs.map((i) => [i.sortOrder, i.id]))

  const insertedSteps = await db
    .insert(recipeSteps)
    .values([
      { recipeId: carbonara.id, stepNumber: 1, title: 'Tészta főzése', description: 'Forralj sós vizet és főzd al dentére a spagettit. Tegyél félre 1 dl főzővizet.', durationMin: 10 },
      { recipeId: carbonara.id, stepNumber: 2, title: 'Szalonna pirítása', description: 'Kockázd fel és közepes lángon pirítsd ropogósra a szalonnát.', durationMin: 6 },
      { recipeId: carbonara.id, stepNumber: 3, title: 'Tojásos szósz keverése', description: 'Keverd össze a tojássárgáját, a reszelt sajtot és bőséges borsot.', durationMin: 3 },
      { recipeId: carbonara.id, stepNumber: 4, title: 'Összeforgatás', description: 'Húzd le a serpenyőt a tűzről, forgasd össze a tésztát a szalonnával, majd a tojásos krémmel és kevés főzővízzel.', durationMin: 2 },
    ])
    .returning()

  const stepByNum = new Map(insertedSteps.map((s) => [s.stepNumber, s.id]))
  const s1 = stepByNum.get(1)!
  const s2 = stepByNum.get(2)!
  const s3 = stepByNum.get(3)!
  const s4 = stepByNum.get(4)!
  await db.insert(recipeStepDependencies).values([
    { stepId: s4, dependsOnStepId: s1 },
    { stepId: s4, dependsOnStepId: s2 },
    { stepId: s4, dependsOnStepId: s3 },
  ])
  await db.insert(recipeStepIngredients).values([
    { stepId: s1, ingredientId: ingByOrder.get(0)! },
    { stepId: s2, ingredientId: ingByOrder.get(1)! },
    { stepId: s3, ingredientId: ingByOrder.get(2)! },
    { stepId: s3, ingredientId: ingByOrder.get(3)! },
    { stepId: s3, ingredientId: ingByOrder.get(4)! },
    { stepId: s4, ingredientId: ingByOrder.get(0)! },
    { stepId: s4, ingredientId: ingByOrder.get(1)! },
  ])

  const [palacsinta] = await db
    .insert(recipes)
    .values({
      title: 'Titkos családi palacsinta (privát)',
      description: 'Példa privát receptre — csak a szerző (vagy admin) láthatja.',
      baseServings: 4,
      prepTimeMin: 10,
      cookTimeMin: 20,
      difficulty: 'EASY',
      isPrivate: true,
      categoryId: dessertId,
      authorId: author.id,
    })
    .returning()

  await db.insert(recipeIngredients).values([
    { recipeId: palacsinta.id, sortOrder: 0, name: 'Finomliszt', amount: '200', unit: 'G', scalable: true },
    { recipeId: palacsinta.id, sortOrder: 1, name: 'Tej', amount: '300', unit: 'ML', scalable: true },
    { recipeId: palacsinta.id, sortOrder: 2, name: 'Szénsavas ásványvíz', amount: '150', unit: 'ML', scalable: true },
    { recipeId: palacsinta.id, sortOrder: 3, name: 'Tojás', amount: '2', unit: 'DB', scalable: true },
  ])
}

if (import.meta.main) {
  const withDev = process.argv.includes('--dev')
  if (withDev) {
    await seedDevSampleData()
    console.log('Seeded taxonomy + sample dev data.')
  } else {
    await seedTaxonomy()
    console.log('Seeded taxonomy.')
  }
  process.exit(0)
}
