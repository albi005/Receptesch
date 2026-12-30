import { describe, expect, test } from 'bun:test'
import {
  findMentionedIngredients,
  segmentStepTextWithIngredients,
} from './ingredientLinker'

describe('findMentionedIngredients – Hungarian inflection and stems', () => {
  test('matches compound ingredient forms and their inflected head nouns', () => {
    const ingredients = [
      { id: 1, name: 'vöröshagyma' },
      { id: 2, name: 'fokhagyma' },
      { id: 3, name: 'paradicsomlé' },
      { id: 4, name: 'vörösbab' },
      { id: 5, name: 'só' },
    ]

    expect(
      findMentionedIngredients(
        'A vöröshagymát és a fokhagymát apróra vágjuk, majd a babot a paradicsomlével felöntjük. Sóval, sózd meg.',
        ingredients,
      ),
    ).toEqual([1, 2, 4, 3, 5])

    expect(findMentionedIngredients('Hagymát és hagymával készítjük.', ingredients)).toEqual([1])
    expect(findMentionedIngredients('A paradicsomlevet felforraljuk.', ingredients)).toEqual([3])
    expect(findMentionedIngredients('A vörösbabot beáztatjuk.', ingredients)).toEqual([4])
    expect(findMentionedIngredients('A babot beáztatjuk.', ingredients)).toEqual([4])
  })

  test('handles fleeting-vowel stems and assimilated instrumental suffixes', () => {
    const ingredients = [
      { id: 10, name: 'cukor' },
      { id: 11, name: 'liszt' },
      { id: 12, name: 'tojás' },
      { id: 13, name: 'tej' },
      { id: 14, name: 'olaj' },
    ]

    expect(
      findMentionedIngredients(
        'A lisztet a tojással, a tejjel és a cukorral összekeverjük, majd olajjal kikenjük.',
        ingredients,
      ),
    ).toEqual([11, 12, 13, 10, 14])

    expect(findMentionedIngredients('Adj hozzá kevés cukrot.', ingredients)).toEqual([10])
  })

  test('deduplicates repeated mentions and orders by first appearance', () => {
    const ingredients = [
      { id: 1, name: 'só' },
      { id: 2, name: 'bors' },
      { id: 3, name: 'paprika' },
    ]

    expect(
      findMentionedIngredients(
        'A paprikát meghintjük, majd sózzuk, végül borssal és még több sóval ízesítjük.',
        ingredients,
      ),
    ).toEqual([3, 1, 2])
  })

  test('is case- and accent-insensitive during matching', () => {
    const ingredients = [{ id: 1, name: 'vöröshagyma' }]

    expect(findMentionedIngredients('VÖRÖSHAGYMÁVAL készül.', ingredients)).toEqual([1])
    expect(findMentionedIngredients('voroshagymaval keszul.', ingredients)).toEqual([1])
  })

  test('returns nothing for empty text or empty ingredient list', () => {
    expect(findMentionedIngredients('', [{ id: 1, name: 'só' }])).toEqual([])
    expect(findMentionedIngredients('Valami szöveg.', [])).toEqual([])
  })
})

describe('findMentionedIngredients – false positives and short words', () => {
  test('só matches its own forms but not második, borsó or sok', () => {
    const ingredients = [
      { id: 1, name: 'só' },
      { id: 2, name: 'borsó' },
    ]

    expect(findMentionedIngredients('A második lépésben a borsót megfőzzük.', ingredients)).toEqual([2])
    expect(findMentionedIngredients('A második lépésben sóval ízesítjük.', ingredients)).toEqual([1])
    expect(findMentionedIngredients('Sózd meg, sózd meg!', ingredients)).toEqual([1])
    expect(findMentionedIngredients('Egy csipet só.', ingredients)).toEqual([1])
    expect(findMentionedIngredients('Adj hozzá sok vizet.', ingredients)).toEqual([])
    expect(findMentionedIngredients('A borsóval készül.', ingredients)).toEqual([2])
  })

  test('bor does not match bors or borsó', () => {
    const ingredients = [
      { id: 1, name: 'bor' },
      { id: 2, name: 'borsó' },
      { id: 3, name: 'bors' },
    ]

    expect(findMentionedIngredients('A borsóval és a borssal fűszerezzük.', ingredients)).toEqual([2, 3])
    expect(findMentionedIngredients('Egy pohár borral megfőzzük.', ingredients)).toEqual([1])
  })

  test('short culinary words match their inflections', () => {
    const ingredients = [
      { id: 1, name: 'tej' },
      { id: 2, name: 'víz' },
      { id: 3, name: 'vaj' },
      { id: 4, name: 'méz' },
      { id: 5, name: 'bor' },
    ]

    expect(
      findMentionedIngredients(
        'A tejet a vízzel, a vajjal és a mézzel összekeverjük, végül egy korty bort adunk hozzá.',
        ingredients,
      ),
    ).toEqual([1, 2, 3, 4, 5])
  })

  test('ignores too-short non-culinary tokens and stopwords', () => {
    const ingredients = [
      { id: 1, name: 'pi' },
      { id: 2, name: 'ek' },
      { id: 3, name: 'tk' },
      { id: 4, name: 'só' },
    ]

    expect(findMentionedIngredients('A piros paprika finom, egy ek sóval is jó.', ingredients)).toEqual([4])
  })
})

describe('findMentionedIngredients – multi-word ingredient names', () => {
  const ingredients = [
    { id: 1, name: 'darált sertéshús' },
    { id: 2, name: 'frissen őrölt fekete bors' },
    { id: 3, name: 'spagetti tészta' },
    { id: 4, name: 'só' },
  ]

  test('matches full meaningful phrases and the head noun', () => {
    expect(findMentionedIngredients('A darált sertéshúst megpirítjuk.', ingredients)).toEqual([1])
    expect(findMentionedIngredients('A sertéshúst megpirítjuk.', ingredients)).toEqual([1])
    expect(findMentionedIngredients('A húst megpirítjuk.', ingredients)).toEqual([1])
    expect(findMentionedIngredients('A húst sóval fűszerezzük.', ingredients)).toEqual([1, 4])
  })

  test('extracts the meaningful head from long ingredient phrases', () => {
    expect(findMentionedIngredients('A frissen őrölt fekete borsot rászórjuk.', ingredients)).toEqual([2])
    expect(findMentionedIngredients('Borsot és frissen őrölt borsot teszünk rá.', ingredients)).toEqual([2])
    expect(findMentionedIngredients('A fekete kávét megfőzzük.', ingredients)).toEqual([])
    expect(findMentionedIngredients('A frissen sült krumplit megeszük.', ingredients)).toEqual([])
  })

  test('handles spagetti tészta via phrase, modifier or head', () => {
    expect(findMentionedIngredients('A spagetti tésztát kifőzzük.', ingredients)).toEqual([3])
    expect(findMentionedIngredients('A spagettit kifőzzük.', ingredients)).toEqual([3])
    expect(findMentionedIngredients('A tésztát kifőzzük.', ingredients)).toEqual([3])
  })
})

describe('findMentionedIngredients – real Hungarian recipes', () => {
  test('Carbonara steps', () => {
    const carbonara = [
      { id: 1, name: 'spagetti tészta' },
      { id: 2, name: 'tojás' },
      { id: 3, name: 'pecorino sajt' },
      { id: 4, name: 'guanciale' },
      { id: 5, name: 'frissen őrölt fekete bors' },
      { id: 6, name: 'só' },
    ]

    const step1 =
      'A spagetti tésztát bő, sós vízben kifőzzük. A tojást a reszelt pecorino sajttal és a frissen őrölt fekete borssal összekeverjük.'
    const step2 = 'A guancialét kis lángon megpirítjuk.'

    expect(findMentionedIngredients(step1, carbonara)).toEqual([1, 6, 2, 3, 5])
    expect(findMentionedIngredients(step2, carbonara)).toEqual([4])
  })

  test('Gyors chilis bab steps', () => {
    const chili = [
      { id: 1, name: 'vörösbab' },
      { id: 2, name: 'darált sertéshús' },
      { id: 3, name: 'vöröshagyma' },
      { id: 4, name: 'fokhagyma' },
      { id: 5, name: 'paradicsomlé' },
      { id: 6, name: 'só' },
      { id: 7, name: 'frissen őrölt fekete bors' },
      { id: 8, name: 'őrölt kömény' },
    ]

    const steps = [
      'A vöröshagymát és a fokhagymát apróra vágjuk, majd a darált sertéshúst megpirítjuk.',
      'Hozzáadjuk a babot, a paradicsomlevet és a köményt, sóval, borssal ízesítjük.',
    ]

    expect(findMentionedIngredients(steps[0], chili)).toEqual([3, 4, 2])
    expect(findMentionedIngredients(steps[1], chili)).toEqual([1, 5, 8, 6, 7])
  })

  test('Palacsinta steps', () => {
    const pancakes = [
      { id: 1, name: 'liszt' },
      { id: 2, name: 'tej' },
      { id: 3, name: 'tojás' },
      { id: 4, name: 'só' },
      { id: 5, name: 'cukor' },
      { id: 6, name: 'olaj' },
      { id: 7, name: 'szénsavas víz' },
    ]

    const steps = [
      'A lisztet, a tojást, a tejet és a sót csomómentesre keverjük.',
      'A szénsavas vizet hozzáöntjük, majd egy serpenyőt olajjal felforrósítunk.',
      'A kész palacsintákat cukorral megszórjuk.',
    ]

    expect(findMentionedIngredients(steps[0], pancakes)).toEqual([1, 3, 2, 4])
    expect(findMentionedIngredients(steps[1], pancakes)).toEqual([7, 6])
    expect(findMentionedIngredients(steps[2], pancakes)).toEqual([5])
  })
})

describe('segmentStepTextWithIngredients', () => {
  test('preserves original casing, punctuation and text content', () => {
    const text = 'A SÓVAL és a tejet összekeverjük.'
    const candidates = [
      { id: 1, name: 'só' },
      { id: 2, name: 'tej' },
    ]

    const segments = segmentStepTextWithIngredients(text, candidates)

    expect(segments).toEqual([
      { type: 'text', text: 'A ' },
      { type: 'ingredient', text: 'SÓVAL', ingredient: candidates[0] },
      { type: 'text', text: ' és a ' },
      { type: 'ingredient', text: 'tejet', ingredient: candidates[1] },
      { type: 'text', text: ' összekeverjük.' },
    ])
    expect(segments.map((segment) => segment.text).join('')).toBe(text)
  })

  test('prefers the longest non-overlapping match', () => {
    const phrase = { id: 2, name: 'frissen őrölt fekete bors' }
    const simple = { id: 1, name: 'bors' }
    const text = 'A frissen őrölt fekete borsot rászórjuk.'

    expect(segmentStepTextWithIngredients(text, [simple, phrase])).toEqual([
      { type: 'text', text: 'A frissen őrölt ' },
      { type: 'ingredient', text: 'fekete borsot', ingredient: phrase },
      { type: 'text', text: ' rászórjuk.' },
    ])
  })

  test('longest match wins when candidates overlap at the same start', () => {
    const short = { id: 1, name: 'spagetti' }
    const long = { id: 2, name: 'spagetti tészta' }
    const text = 'A spagetti tésztát kifőzzük.'

    expect(segmentStepTextWithIngredients(text, [short, long])).toEqual([
      { type: 'text', text: 'A ' },
      { type: 'ingredient', text: 'spagetti tésztát', ingredient: long },
      { type: 'text', text: ' kifőzzük.' },
    ])
  })

  test('never splits inside words and avoids false positive highlights', () => {
    const ingredients = [
      { id: 1, name: 'só' },
      { id: 2, name: 'borsó' },
    ]
    const text = 'A második lépésben a borsót és a sót használjuk.'

    expect(segmentStepTextWithIngredients(text, ingredients)).toEqual([
      { type: 'text', text: 'A második lépésben a ' },
      { type: 'ingredient', text: 'borsót', ingredient: ingredients[1] },
      { type: 'text', text: ' és a ' },
      { type: 'ingredient', text: 'sót', ingredient: ingredients[0] },
      { type: 'text', text: ' használjuk.' },
    ])
  })

  test('returns plain text when nothing matches, and empty array for empty text', () => {
    const text = 'Csak második és borsó van itt.'
    expect(segmentStepTextWithIngredients(text, [{ id: 1, name: 'só' }])).toEqual([
      { type: 'text', text },
    ])
    expect(segmentStepTextWithIngredients('', [{ id: 1, name: 'só' }])).toEqual([])
    expect(segmentStepTextWithIngredients(text, [])).toEqual([{ type: 'text', text }])
  })

  test('highlights multiple inflected ingredients in a realistic step', () => {
    const candidates = [
      { id: 1, name: 'vöröshagyma' },
      { id: 2, name: 'paradicsomlé' },
      { id: 3, name: 'só' },
    ]
    const text = 'A vöröshagymát megpirítjuk, felöntjük a paradicsomlével, és sóval ízesítjük.'

    const segments = segmentStepTextWithIngredients(text, candidates)
    expect(segments.filter((segment) => segment.type === 'ingredient')).toEqual([
      { type: 'ingredient', text: 'vöröshagymát', ingredient: candidates[0] },
      { type: 'ingredient', text: 'paradicsomlével', ingredient: candidates[1] },
      { type: 'ingredient', text: 'sóval', ingredient: candidates[2] },
    ])
    expect(segments.map((segment) => segment.text).join('')).toBe(text)
  })

  test('prefers exact single-word ingredient over multi-word head noun on tie', () => {
    const candidates = [
      { id: 1, name: 'Vaníliás cukor' },
      { id: 2, name: 'Cukor' },
    ]
    const text = 'A tejfölt a cukorral és vaníliás cukorral kikeverjük.'
    const segments = segmentStepTextWithIngredients(text, candidates)
    expect(segments.filter((segment) => segment.type === 'ingredient')).toEqual([
      { type: 'ingredient', text: 'cukorral', ingredient: candidates[1] },
      { type: 'ingredient', text: 'vaníliás cukorral', ingredient: candidates[0] },
    ])
  })
})
