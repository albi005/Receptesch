export function toSlug(input: string): string {
  const normalized = input.trim().toLowerCase().normalize('NFD')
  const withoutAccents = normalized.replace(/\p{Diacritic}+/gu, '')
  const slug = withoutAccents.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug || 'item'
}

export const huCollator = new Intl.Collator('hu-HU', { sensitivity: 'accent' })

export function compareHu(a: string, b: string): number {
  return huCollator.compare(a, b)
}

export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&')
}
