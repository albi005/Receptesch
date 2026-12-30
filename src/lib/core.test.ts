import { describe, expect, test } from 'bun:test'
import { getStepCookStatus, stepsToMermaid, validateStepDag, wouldCreateCycle } from './dag'
import { formatCountdown, formatDuration, formatSourceHost, formatSourceUrlLabel } from './labels'
import { formatNumberHu, scaleIngredient } from './portionCalculator'
import { recipeSourceInputSchema } from './schemas'
import { buildShoppingListText } from './shoppingList'
import { compareHu, escapeLikePattern, toSlug } from './slug'

describe('DAG validation and Mermaid generation', () => {
  const steps = [
    { stepNumber: 1, title: 'Tészta főzés', description: '', durationMin: 10, dependsOn: [] },
    { stepNumber: 2, title: 'Szósz', description: '', durationMin: 5, dependsOn: [] },
    { stepNumber: 3, title: 'Összeforgatás', description: '', durationMin: 2, dependsOn: [1, 2] },
  ]

  test('accepts valid DAG', () => {
    expect(() => validateStepDag(steps)).not.toThrow()
  })

  test('rejects direct and indirect cycles', () => {
    expect(wouldCreateCycle(steps, 3, 1)).toBe(true)
    expect(wouldCreateCycle(steps, 1, 1)).toBe(true)
    expect(wouldCreateCycle(steps, 2, 1)).toBe(false)

    const cyclic = [
      { stepNumber: 1, title: 'A', description: '', durationMin: 1, dependsOn: [2] },
      { stepNumber: 2, title: 'B', description: '', durationMin: 1, dependsOn: [1] },
    ]
    expect(() => validateStepDag(cyclic)).toThrow(/kört tartalmaz/)
  })

  test('computes cook mode step status accurately', () => {
    const valid = new Set([1, 2, 3])
    expect(getStepCookStatus(steps[0], new Set(), valid)).toBe('ready')
    expect(getStepCookStatus(steps[2], new Set([1]), valid)).toBe('locked')
    expect(getStepCookStatus(steps[2], new Set([1, 2]), valid)).toBe('ready')
    expect(getStepCookStatus(steps[2], new Set([1, 2, 3]), valid)).toBe('done')
  })

  test('generates Mermaid flowchart with classes', () => {
    const code = stepsToMermaid(steps, { direction: 'LR', completedSteps: new Set([1]) })
    expect(code).toContain('flowchart LR')
    expect(code).toContain('S1 --> S3')
    expect(code).toContain('class S1 done')
    expect(code).toContain('class S2 ready')
    expect(code).toContain('class S3 locked')
  })
})

describe('Portion calculator & shopping list', () => {
  test('scales and converts metric units cleanly', () => {
    const scaled = scaleIngredient(
      { id: 1, name: 'Liszt', amount: 600, unit: 'G', scalable: true, note: null },
      2,
      4,
    )
    expect(scaled.unit).toBe('KG')
    expect(scaled.formattedAmount).toBe('1,2')

    const vol = scaleIngredient(
      { id: 2, name: 'Tej', amount: 500, unit: 'ML', scalable: true, note: null },
      2,
      4,
    )
    expect(vol.unit).toBe('L')
    expect(vol.formattedAmount).toBe('1')
  })

  test('does not scale IZLES_SZERINT', () => {
    const scaled = scaleIngredient(
      { id: 3, name: 'Só', amount: null, unit: 'IZLES_SZERINT', scalable: true, note: null },
      2,
      8,
    )
    expect(scaled.scalable).toBe(false)
    expect(scaled.formattedAmount).toBe('')
  })

  test('builds markdown and plain shopping list omitting owned items', () => {
    const items = [
      scaleIngredient({ id: 1, name: 'Liszt', amount: 250, unit: 'G', scalable: true, note: null }, 2, 2),
      scaleIngredient({ id: 2, name: 'Só', amount: null, unit: 'IZLES_SZERINT', scalable: false, note: null }, 2, 2),
    ]
    const md = buildShoppingListText('Palacsinta', 2, items, new Set([2]), 'markdown')
    expect(md).toContain('- [ ] 250 g Liszt')
    expect(md).not.toContain('Só')
  })
})

describe('Labels, countdown & Hungarian helpers', () => {
  test('formats countdowns and durations', () => {
    expect(formatCountdown(0)).toBe('00:00')
    expect(formatCountdown(65)).toBe('01:05')
    expect(formatCountdown(3661)).toBe('1:01:01')
    expect(formatDuration(90)).toBe('1 óra 30 perc')
    expect(formatNumberHu(1.5)).toBe('1,5')
  })

  test('slugifies and collates Hungarian strings', () => {
    expect(toSlug('Péksütemény & Kolesz-barát')).toBe('peksutemeny-kolesz-barat')
    expect(compareHu('áfonya', 'alma')).toBeLessThan(0)
    expect(compareHu('cukor', 'csirke')).toBeLessThan(0)
    expect(compareHu('olaj', 'őszibarack')).toBeLessThan(0)
    expect(escapeLikePattern('100%_test\\a')).toBe('100\\%\\_test\\\\a')
  })
})

describe('Recipe sources validation and formatting', () => {
  test('accepts URL-only, label-only, and combined sources', () => {
    expect(recipeSourceInputSchema.safeParse({ url: 'https://www.nosalty.hu/recept/teszt' }).success).toBe(true)
    expect(recipeSourceInputSchema.safeParse({ label: 'Nagymama receptfüzete, 42. o.' }).success).toBe(true)
    expect(
      recipeSourceInputSchema.safeParse({
        label: 'NoSalty',
        url: 'https://www.nosalty.hu/recept/teszt',
      }).success,
    ).toBe(true)
  })

  test('rejects empty sources and non-http(s) URLs', () => {
    expect(recipeSourceInputSchema.safeParse({ label: '   ', url: '' }).success).toBe(false)
    expect(recipeSourceInputSchema.safeParse({ url: 'javascript:alert(1)' }).success).toBe(false)
    expect(recipeSourceInputSchema.safeParse({ url: 'not a url' }).success).toBe(false)
  })

  test('formats source host and display URL cleanly', () => {
    expect(formatSourceHost('https://www.nosalty.hu/recept/gyors-chilis-bab')).toBe('nosalty.hu')
    expect(formatSourceUrlLabel('https://www.nosalty.hu/recept/gyors-chilis-bab')).toBe(
      'nosalty.hu/recept/gyors-chilis-bab',
    )
    expect(formatSourceUrlLabel('https://streetkitchen.hu/')).toBe('streetkitchen.hu')
  })
})
