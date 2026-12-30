/**
 * Hungarian-aware ingredient mention detection and inline text segmentation.
 *
 * The matcher is deliberately precision-oriented: Hungarian is heavily
 * agglutinative and accent folding alone would create false positives such as
 * "só" matching "második" or "borsó". Text words are therefore only accepted
 * when the remainder after the ingredient stem parses as a plausible chain of
 * Hungarian inflection suffixes.
 */

type IngredientLike = { id: number; name: string }

interface Token {
  raw: string
  norm: string
  start: number
  end: number
}

interface IngredientForm<T extends IngredientLike> {
  ingredient: T
  order: number
  bases: string[]
  phrase: string[] | null
}

interface Span {
  start: number
  end: number
}

export type StepSegment<T extends IngredientLike = IngredientLike> =
  | { type: 'text'; text: string }
  | { type: 'ingredient'; text: string; ingredient: T }

const STOPWORDS = new Set([
  'friss',
  'frissen',
  'orolt',
  'finom',
  'nagy',
  'kis',
  'szaraz',
  'hideg',
  'meleg',
  'darab',
  'szelet',
  'konzerv',
  'ek',
  'tk',
])

/** Short (<3 char) words that are still meaningful ingredients on their own. */
const SHORT_CULINARY = new Set([
  'so', // só
  'tej',
  'viz', // víz
  'vaj',
  'mez', // méz
  'bor',
  'bab',
  'tea',
  'rum',
  'jeg', // jég
])

/**
 * Preparation/colour adjectives that should not trigger a match on their own
 * when they are an optional modifier in a multi-word ingredient name.
 */
const MODIFIER_BLACKLIST = new Set([
  'feher',
  'fekete',
  'piros',
  'voros',
  'zold',
  'kek',
  'sarga',
  'barna',
  'szurke',
  'arany',
  'ezust',
  'daralt',
  'vagott',
  'apritott',
  'reszelt',
  'szeletelt',
  'karikazott',
  'kockazott',
  'olvasztott',
  'fott',
  'sult',
  'nyers',
  'fagyasztott',
  'edes',
  'csipos',
  'savanyu',
  'keseru',
  'sos',
  'sotlan',
  'langyos',
  'forro',
  'kozepes',
  'apro',
  'kisebb',
  'nagyobb',
])

/**
 * Common Hungarian food head nouns. Used to find the semantic head of
 * compounds such as "vöröshagyma" -> "hagyma" or "vörösbab" -> "bab".
 *
 * A word that is itself in this set is treated as a lexicalised unit and is
 * not split further (e.g. "fokhagyma" is garlic, not onion; "borsó" is not
 * "só").
 */
const HEAD_LEXICON = new Set([
  'hagyma',
  'bab',
  'hus',
  'bors',
  'teszta',
  'leves',
  'martas',
  'szosz',
  'olaj',
  'liszt',
  'cukor',
  'so',
  'tej',
  'viz',
  'vaj',
  'mez',
  'bor',
  'ecet',
  'tejszin',
  'tejfol',
  'sajt',
  'tojas',
  'krumpli',
  'burgonya',
  'rizs',
  'pasta',
  'kenyer',
  'zsemle',
  'alma',
  'korte',
  'szilva',
  'meggy',
  'cseresznye',
  'barack',
  'paradicsom',
  'paprika',
  'cukkini',
  'repa',
  'sargarepa',
  'karalabe',
  'kaposzta',
  'kel',
  'spenot',
  'salata',
  'gomba',
  'csirke',
  'pulyka',
  'sertes',
  'marha',
  'hal',
  'tonhal',
  'kolbasz',
  'szalonna',
  'sonka',
  'szalami',
  'joghurt',
  'kefir',
  'bazsalikom',
  'oregano',
  'fuszer',
  'borso',
  'fokhagyma',
  'mogyoro',
  'mandula',
  'dio',
  'mazsola',
  'csoki',
  'kakao',
  'vanilia',
  'fahej',
  'szegfuszeg',
  'tukor',
  'puding',
  'zselatin',
  'kemenyito',
  'sutopor',
  'eleszto',
  'lekvar',
  'dzsem',
  'majonez',
  'mustar',
  'ketchup',
  'worcestershire',
  'guanciale',
  'pecorino',
  'parmezan',
  'mozzarella',
  'bacon',
  'spagetti',
])

// Suffix particles, accent-folded (á -> a, é -> e, í -> i, ó/ö/ő -> o, ú/ü/ű -> u).
// They are allowed to chain recursively, e.g. hagyma + k + kal or bor + unk + at.
const SUFFIX_PARTICLES = Array.from(
  new Set([
    // accusative
    't',
    'at',
    'et',
    'ot',
    // plural
    'k',
    'ak',
    'ek',
    'ok',
    // possessive
    'm',
    'd',
    'a',
    'e',
    'ja',
    'je',
    'ad',
    'ed',
    'od',
    'am',
    'em',
    'om',
    'unk',
    'atok',
    'etek',
    'otok',
    'uk',
    'juk',
    // adjective-forming -s / -as / -es / -os
    's',
    'as',
    'es',
    'os',
    // case suffixes
    'nak',
    'nek',
    'ban',
    'ben',
    'ba',
    'be',
    'bol',
    'ra',
    're',
    'rol',
    'tol',
    'hoz',
    'hez',
    'ig',
    'ul',
    'val',
    'vel',
    'ert',
    'kent',
    'nal',
    'nel',
    'on',
    'en',
    'na',
    'ne',
    'stul',
    'keppen',
    // instrumental after plural k (hagymákkal)
    'kal',
    'kel',
    // verb-forming / imperative suffixes (sózd, sózzuk, sózva)
    'z',
    'zz',
    'zd',
    'zom',
    'zod',
    'za',
    'ze',
    'zuk',
    'zzuk',
    'zni',
    'zunk',
    'ztok',
    'zva',
    'zott',
  ]),
).sort((a, b) => b.length - a.length)

const WORD_RE = /\p{L}+/gu
const COMBINING_MARKS_RE = /\p{M}/gu

function foldHungarian(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS_RE, '')
}

function isVowel(char: string | undefined): boolean {
  return char !== undefined && 'aeiou'.includes(char)
}

function tokenizeText(text: string): Token[] {
  const tokens: Token[] = []
  for (const match of text.matchAll(WORD_RE)) {
    const raw = match[0]
    const start = match.index ?? 0
    tokens.push({
      raw,
      norm: foldHungarian(raw),
      start,
      end: start + raw.length,
    })
  }
  return tokens
}

function isMeaningfulToken(token: string): boolean {
  if (!token || STOPWORDS.has(token)) return false
  return token.length >= 3 || SHORT_CULINARY.has(token)
}

function getCompoundHead(word: string): string | null {
  // Lexicalised words stay intact (fokhagyma must not turn into hagyma).
  if (HEAD_LEXICON.has(word)) return word
  // Longest lexicon suffix, with at least a 2-letter prefix.
  for (let length = word.length - 2; length >= 3; length--) {
    const suffix = word.slice(word.length - length)
    if (HEAD_LEXICON.has(suffix)) return suffix
  }
  return null
}

function buildIngredientForm<T extends IngredientLike>(
  ingredient: T,
  order: number,
): IngredientForm<T> | null {
  const tokens = tokenizeText(ingredient.name).map((token) => token.norm)
  const meaningful = tokens.filter(isMeaningfulToken)
  const core =
    meaningful.length > 0
      ? meaningful
      : tokens.filter((token) => token.length >= 3 || SHORT_CULINARY.has(token))

  if (core.length === 0) return null

  const bases = new Set<string>()
  const addBase = (base: string | null) => {
    if (!base) return
    if (base.length >= 3 || SHORT_CULINARY.has(base)) bases.add(base)
  }

  const head = core[core.length - 1]
  addBase(head)

  const compoundHead = getCompoundHead(head)
  if (compoundHead && compoundHead !== head) addBase(compoundHead)

  if (core.length > 1) {
    // Joined form so "vörös hagyma" also matches "vöröshagymát".
    addBase(core.join(''))

    // Standalone modifiers such as "spagetti" in "spagetti tészta".
    for (const token of core.slice(0, -1)) {
      if (!MODIFIER_BLACKLIST.has(token)) addBase(token)
    }
  }

  return {
    ingredient,
    order,
    bases: [...bases],
    phrase: core.length >= 2 ? core : null,
  }
}

function getStemVariants(base: string): string[] {
  const variants = [base]
  // Fleeting-vowel stems: cukor -> cukr (cukrot), eper -> epr (epret).
  if (base.length >= 4 && !isVowel(base[base.length - 1])) {
    for (let index = base.length - 1; index >= 0; index--) {
      if (isVowel(base[index])) {
        if (index > 0) {
          const variant = base.slice(0, index) + base.slice(index + 1)
          if (variant.length >= 3 && variant !== base) variants.push(variant)
        }
        break
      }
    }
  }
  return variants
}

function isValidSuffix(remainder: string, root: string): boolean {
  if (remainder.length === 0) return true

  // "sok" / "sokkal" (many) must not match "só".
  if (root === 'so' && (remainder === 'k' || remainder === 'kkal' || remainder === 'kig')) {
    return false
  }

  // "bor" + -s would collide with "bors" (pepper) and "borsó" (pea).
  const allowAdjectiveS = root !== 'bor'

  const lastRootChar = root[root.length - 1]
  if (
    !isVowel(lastRootChar) &&
    (remainder === `${lastRootChar}al` || remainder === `${lastRootChar}el`)
  ) {
    // Assimilated instrumental: borral, kessel, vizzel, tojassal, liszttel.
    return true
  }

  const memo = new Map<string, boolean>()

  const canParse = (rest: string): boolean => {
    if (rest.length === 0) return true
    const cached = memo.get(rest)
    if (cached !== undefined) return cached

    let matched = false
    for (const suffix of SUFFIX_PARTICLES) {
      if (!rest.startsWith(suffix)) continue
      if (suffix === 's' && !allowAdjectiveS) continue
      if (canParse(rest.slice(suffix.length))) {
        matched = true
        break
      }
    }
    memo.set(rest, matched)
    return matched
  }

  if (canParse(remainder)) return true

  // Vowel-final stems get a linking v before some suffixes:
  // paradicsomlé -> paradicsomlevet, paradicsomlevekkel.
  if (isVowel(lastRootChar) && remainder.startsWith('v')) {
    return canParse(remainder.slice(1))
  }

  return false
}

function matchesWord(base: string, token: string): boolean {
  if (!base || !token) return false
  if (token === base) return true
  if (token.length <= base.length) return false

  for (const root of getStemVariants(base)) {
    if (!token.startsWith(root)) continue
    const remainder = token.slice(root.length)
    if (isValidSuffix(remainder, root)) return true
  }
  return false
}

function findSpansForForm<T extends IngredientLike>(
  tokens: Token[],
  form: IngredientForm<T>,
): Span[] {
  const spans: Span[] = []

  for (const token of tokens) {
    for (const base of form.bases) {
      if (matchesWord(base, token.norm)) {
        spans.push({ start: token.start, end: token.end })
        break
      }
    }
  }

  if (form.phrase) {
    const phrase = form.phrase
    const phraseLength = phrase.length
    for (let startIndex = 0; startIndex + phraseLength <= tokens.length; startIndex++) {
      let matches = true
      for (let offset = 0; offset < phraseLength - 1; offset++) {
        if (tokens[startIndex + offset].norm !== phrase[offset]) {
          matches = false
          break
        }
      }
      if (!matches) continue

      const lastToken = tokens[startIndex + phraseLength - 1]
      if (!matchesWord(phrase[phraseLength - 1], lastToken.norm)) continue

      spans.push({
        start: tokens[startIndex].start,
        end: lastToken.end,
      })
    }
  }

  return spans
}

function earliestStart<T extends IngredientLike>(
  tokens: Token[],
  form: IngredientForm<T>,
): number | null {
  const spans = findSpansForForm(tokens, form)
  if (spans.length === 0) return null
  let earliest = spans[0].start
  for (const span of spans) {
    if (span.start < earliest) earliest = span.start
  }
  return earliest
}

/**
 * Returns the IDs of ingredients mentioned in `text`, deduplicated and in
 * order of first appearance.
 */
export function findMentionedIngredients(
  text: string,
  ingredients: Array<{ id: number; name: string }>,
): number[] {
  if (!text.trim() || ingredients.length === 0) return []

  const tokens = tokenizeText(text)
  if (tokens.length === 0) return []

  const found: Array<{ id: number; start: number; order: number }> = []
  ingredients.forEach((ingredient, order) => {
    const form = buildIngredientForm(ingredient, order)
    if (!form) return
    const start = earliestStart(tokens, form)
    if (start !== null) found.push({ id: ingredient.id, start, order })
  })

  found.sort((a, b) => a.start - b.start || a.order - b.order)

  const seen = new Set<number>()
  const result: number[] = []
  for (const item of found) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    result.push(item.id)
  }
  return result
}

/**
 * Splits a step text into plain text and highlighted ingredient spans.
 * Matches are found on word boundaries, longest match wins, and original
 * casing/punctuation is preserved verbatim.
 */
export function segmentStepTextWithIngredients<T extends { id: number; name: string }>(
  text: string,
  candidates: T[],
): StepSegment<T>[] {
  if (text.length === 0) return []

  const tokens = tokenizeText(text)
  if (tokens.length === 0 || candidates.length === 0) {
    return [{ type: 'text', text }]
  }

  const matches: Array<Span & { ingredient: T; order: number; exactName: boolean }> = []
  candidates.forEach((ingredient, order) => {
    const form = buildIngredientForm(ingredient, order)
    if (!form) return
    const exactName = form.phrase === null
    for (const span of findSpansForForm(tokens, form)) {
      matches.push({ ...span, ingredient, order, exactName })
    }
  })

  if (matches.length === 0) return [{ type: 'text', text }]

  matches.sort(
    (a, b) =>
      a.start - b.start ||
      b.end - b.start - (a.end - a.start) ||
      Number(b.exactName) - Number(a.exactName) ||
      a.order - b.order,
  )

  const accepted: Array<{ start: number; end: number; ingredient: T }> = []
  let cursor = 0
  for (const match of matches) {
    if (match.start < cursor) continue
    if (match.end <= match.start) continue
    accepted.push({
      start: match.start,
      end: match.end,
      ingredient: match.ingredient,
    })
    cursor = match.end
  }

  const segments: StepSegment<T>[] = []
  cursor = 0
  for (const match of accepted) {
    if (match.start > cursor) {
      segments.push({ type: 'text', text: text.slice(cursor, match.start) })
    }
    segments.push({
      type: 'ingredient',
      text: text.slice(match.start, match.end),
      ingredient: match.ingredient,
    })
    cursor = match.end
  }
  if (cursor < text.length) {
    segments.push({ type: 'text', text: text.slice(cursor) })
  }
  return segments
}
