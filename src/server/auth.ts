import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import * as client from 'openid-client'
import { and, eq, gt, ilike, ne } from 'drizzle-orm'
import {
  deleteCookie,
  getCookie,
  setCookie,
} from '@tanstack/react-start/server'
import { db, sessions, users } from '~/db'
import type { UserDto } from '~/lib/types'
import { AppError } from './errors'

export const SESSION_COOKIE_NAME = 'receptesch_session'
export const OIDC_STATE_COOKIE_NAME = 'receptesch_oidc'
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 365 // 365 days (sliding renewal)
const SESSION_RENEW_THRESHOLD_MS = 1000 * 60 * 60 * 24 * 300 // renew when < 300 days left (~every 65 days)
const AUTHSCH_ISSUER = 'https://auth.sch.bme.hu'
const PEK_UID_CLAIM = 'pek.sch.bme.hu:uid'

let cachedOidcConfig: client.Configuration | null = null
let cachedBootstrapAdmins: Set<string> | null = null

export function getBootstrapAdminIds(): Set<string> {
  if (cachedBootstrapAdmins) return cachedBootstrapAdmins
  const ids = new Set<string>()

  const adminsPath =
    process.env.RECEPTESCH_ADMINS_FILE ||
    path.resolve(process.cwd(), 'config/admins.properties')
  if (fs.existsSync(adminsPath)) {
    const content = fs.readFileSync(adminsPath, 'utf8')
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#') || line.startsWith('!')) continue
      const sepIdx = line.search(/[=:]/)
      const key = (sepIdx >= 0 ? line.slice(0, sepIdx) : line).trim()
      if (key) ids.add(key)
    }
  }

  const envIds = process.env.RECEPTESCH_ADMIN_IDS ?? ''
  for (const part of envIds.split(',')) {
    const trimmed = part.trim()
    if (trimmed) ids.add(trimmed)
  }

  cachedBootstrapAdmins = ids
  return ids
}

export function isOidcConfigured(): boolean {
  return Boolean(
    process.env.RECEPTESCH_AUTHSCH_ID &&
      process.env.RECEPTESCH_AUTHSCH_KEY &&
      process.env.RECEPTESCH_AUTHSCH_ID !== 'TODO',
  )
}

export function isDevAuthEnabled(): boolean {
  return process.env.DEV_AUTH === 'true' || (process.env.NODE_ENV !== 'production' && !isOidcConfigured())
}

export function getBaseUrl(request?: Request): string {
  if (process.env.RECEPTESCH_BASEURL) {
    return process.env.RECEPTESCH_BASEURL.replace(/\/+$/, '')
  }
  if (request) {
    const url = new URL(request.url)
    const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '')
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host
    return `${proto}://${host}`
  }
  return 'http://localhost:3000'
}

export async function getOidcConfig(): Promise<client.Configuration> {
  if (cachedOidcConfig) return cachedOidcConfig
  const clientId = process.env.RECEPTESCH_AUTHSCH_ID
  const clientSecret = process.env.RECEPTESCH_AUTHSCH_KEY
  if (!clientId || !clientSecret || clientId === 'TODO') {
    throw new AppError(503, 'Az AuthSCH OIDC nincs konfigurálva.')
  }
  cachedOidcConfig = await client.discovery(
    new URL(AUTHSCH_ISSUER),
    clientId,
    clientSecret,
    client.ClientSecretBasic(clientSecret),
  )
  return cachedOidcConfig
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/'
  return raw
}

function isCookieSecure(): boolean {
  if (process.env.RECEPTESCH_COOKIE_SECURE === 'false') return false
  if (process.env.RECEPTESCH_COOKIE_SECURE === 'true') return true
  return process.env.NODE_ENV === 'production'
}

export function toUserDto(row: typeof users.$inferSelect): UserDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    email: row.email ?? null,
    role: row.role,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
  }
}

export async function createSessionForUser(userId: number): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('base64url')
  const sessionId = hashToken(rawToken)
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS)

  await db.insert(sessions).values({
    id: sessionId,
    userId,
    expiresAt,
  })

  return rawToken
}

export function buildSessionCookieHeader(rawToken: string): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${rawToken}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ]
  if (isCookieSecure()) parts.push('Secure')
  return parts.join('; ')
}

export function buildClearCookieHeader(name: string): string {
  const parts = [`${name}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (isCookieSecure()) parts.push('Secure')
  return parts.join('; ')
}

export function setSessionCookie(rawToken: string) {
  setCookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isCookieSecure(),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  })
}

export function clearSessionCookie() {
  deleteCookie(SESSION_COOKIE_NAME, { path: '/' })
}

export function parseCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const k = part.slice(0, idx).trim()
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim())
  }
  return null
}

/**
 * Resolves the active user directly from PostgreSQL on every request,
 * ensuring live enforcement of `role` and `enabled` changes.
 */
export async function getUserFromSessionToken(
  rawToken: string | null | undefined,
  options?: { refreshCookie?: boolean },
): Promise<UserDto | null> {
  if (!rawToken) return null
  const sessionId = hashToken(rawToken)
  const now = new Date()

  const rows = await db
    .select({
      user: users,
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, now)))
    .limit(1)

  const row = rows[0]
  if (!row) return null
  if (!row.user.enabled) {
    await db.delete(sessions).where(eq(sessions.id, sessionId))
    return null
  }

  // Sliding expiration: extend DB session & refresh cookie so active users stay signed in
  const remainingMs = row.expiresAt.getTime() - now.getTime()
  if (remainingMs < SESSION_RENEW_THRESHOLD_MS) {
    const nextExpiry = new Date(now.getTime() + SESSION_TTL_MS)
    void db
      .update(sessions)
      .set({ expiresAt: nextExpiry })
      .where(eq(sessions.id, sessionId))
      .catch(() => {})
    if (options?.refreshCookie) {
      try {
        setSessionCookie(rawToken)
      } catch {
        // Ignore if headers are already sent / outside request context
      }
    }
  }

  return toUserDto(row.user)
}

export async function getCurrentUser(request?: Request): Promise<UserDto | null> {
  if (request) {
    const token = parseCookieFromHeader(request.headers.get('cookie'), SESSION_COOKIE_NAME)
    return getUserFromSessionToken(token)
  }
  const token = getCookie(SESSION_COOKIE_NAME)
  return getUserFromSessionToken(token, { refreshCookie: true })
}

export async function requireUser(request?: Request): Promise<UserDto> {
  const user = await getCurrentUser(request)
  if (!user) throw new AppError(401, 'Bejelentkezés szükséges.')
  return user
}

export async function requireAdmin(request?: Request): Promise<UserDto> {
  const user = await requireUser(request)
  if (user.role !== 'ADMIN') {
    throw new AppError(403, 'Nincs jogosultságod ehhez a művelethez.')
  }
  return user
}

export async function revokeSessionToken(rawToken: string | null | undefined): Promise<void> {
  if (!rawToken) return
  await db.delete(sessions).where(eq(sessions.id, hashToken(rawToken)))
}

export async function revokeAllUserSessions(userId: number): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId))
}

function normalizeUsernameChars(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}+/gu, '')
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
}

function sanitizePekUid(raw: string): string | null {
  const ascii = normalizeUsernameChars(raw).slice(0, 32)
  return ascii.length > 0 ? ascii : null
}

function sanitizeUsername(raw: string): string {
  const ascii = normalizeUsernameChars(raw)
  if (ascii.length >= 3) return ascii.slice(0, 32)
  if (ascii.length > 0) return `${ascii}_user`.slice(0, 32)
  return 'user'
}

async function resolveUniqueUsername(
  base: string,
  currentUserId: number | null,
  currentUsername: string | null,
): Promise<string> {
  if (currentUsername && currentUsername.toLowerCase() === base.toLowerCase()) {
    return base
  }
  const taken = async (candidate: string) => {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(
        currentUserId != null
          ? and(ilike(users.username, candidate), ne(users.id, currentUserId))
          : ilike(users.username, candidate),
      )
      .limit(1)
    return existing.length > 0
  }

  if (!(await taken(base))) return base

  let suffix = 2
  while (true) {
    const suffixStr = `_${suffix}`
    const candidate = base.slice(0, 32 - suffixStr.length) + suffixStr
    if (currentUsername && currentUsername.toLowerCase() === candidate.toLowerCase()) {
      return candidate
    }
    if (!(await taken(candidate))) return candidate
    suffix++
  }
}

export interface OidcClaimsInput {
  sub: string
  name?: string | null
  email?: string | null
  nickname?: string | null
  preferred_username?: string | null
  [PEK_UID_CLAIM]?: string | null
}

export async function upsertOidcUser(claims: OidcClaimsInput): Promise<UserDto> {
  const internalId = claims.sub?.trim()
  if (!internalId) throw new AppError(400, 'Hiányzó OIDC subject azonosító.')

  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.externalId, internalId))
    .limit(1)

  if (existing && !existing.enabled) {
    throw new AppError(403, 'account_disabled')
  }

  const isBootstrapAdmin = getBootstrapAdminIds().has(internalId)
  const pekUidRaw = typeof claims[PEK_UID_CLAIM] === 'string' ? claims[PEK_UID_CLAIM].trim() : null
  const email = claims.email?.trim() || null
  const displayName =
    (claims.name?.trim() ||
      claims.nickname?.trim() ||
      claims.preferred_username?.trim() ||
      'Ismeretlen').slice(0, 64)

  if (existing) {
    const nextRole = isBootstrapAdmin ? 'ADMIN' : existing.role
    let nextUsername = existing.username
    const pekBase = pekUidRaw ? sanitizePekUid(pekUidRaw) : null
    if (pekBase) {
      nextUsername = await resolveUniqueUsername(pekBase, existing.id, existing.username)
    }
    const [updated] = await db
      .update(users)
      .set({
        role: nextRole,
        email: email ?? existing.email,
        username: nextUsername,
      })
      .where(eq(users.id, existing.id))
      .returning()
    return toUserDto(updated)
  }

  const base =
    (pekUidRaw ? sanitizePekUid(pekUidRaw) : null) ??
    sanitizeUsername(
      claims.preferred_username ||
        claims.nickname ||
        email?.split('@')[0] ||
        displayName,
    )
  const username = await resolveUniqueUsername(base, null, null)

  const [created] = await db
    .insert(users)
    .values({
      externalId: internalId,
      username,
      displayName,
      email,
      role: isBootstrapAdmin ? 'ADMIN' : 'USER',
      enabled: true,
    })
    .returning()

  return toUserDto(created)
}
