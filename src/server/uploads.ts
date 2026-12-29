import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { AppError } from './errors'

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const SAFE_FILENAME = /^[a-fA-F0-9-]+\.(jpg|png|webp)$/

function getUploadDir(): string {
  return path.resolve(process.env.RECEPTESCH_UPLOAD_DIR || process.env.UPLOAD_DIR || './data/uploads')
}

export function detectImageExtension(bytes: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpg'
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'webp'
  }
  return null
}

export function mediaTypeForFilename(filename: string): string {
  if (filename.endsWith('.jpg')) return 'image/jpeg'
  if (filename.endsWith('.png')) return 'image/png'
  if (filename.endsWith('.webp')) return 'image/webp'
  return 'application/octet-stream'
}

export function toPublicImageUrl(filename: string | null | undefined): string | null {
  if (!filename || !filename.trim()) return null
  return `/api/uploads/${filename}`
}

export async function storeImageBytes(bytes: Uint8Array): Promise<string> {
  if (bytes.length === 0) {
    throw new AppError(400, 'A feltöltött fájl üres.')
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new AppError(413, 'A kép mérete legfeljebb 5 MB lehet.')
  }
  const ext = detectImageExtension(bytes)
  if (!ext) {
    throw new AppError(400, 'Csak JPEG, PNG vagy WebP képek tölthetők fel.')
  }

  const rootDir = getUploadDir()
  await fs.mkdir(rootDir, { recursive: true })
  const filename = `${crypto.randomUUID()}.${ext}`
  const target = path.resolve(rootDir, filename)
  await fs.writeFile(target, bytes)
  return filename
}

export async function storeUploadedFile(file: File): Promise<string> {
  if (file.size === 0) {
    throw new AppError(400, 'A feltöltött fájl üres.')
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new AppError(413, 'A kép mérete legfeljebb 5 MB lehet.')
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  return storeImageBytes(bytes)
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) {
    return true
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) {
    return true
  }
  const m = h.match(/^172\.(\d+)\./)
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true
  if (/^(fc|fd|fe80)/i.test(h)) return true
  return false
}

export async function storeImageFromUrl(rawUrl: string): Promise<string> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new AppError(400, 'Érvénytelen kép URL.')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError(400, 'Csak HTTP/HTTPS kép URL támogatott.')
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new AppError(400, 'Belső hálózati URL nem engedélyezett.')
  }

  const res = await fetch(parsed.toString(), {
    redirect: 'follow',
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    throw new AppError(400, `A kép letöltése sikertelen (HTTP ${res.status}).`)
  }
  const bytes = new Uint8Array(await res.arrayBuffer())
  return storeImageBytes(bytes)
}

export async function loadImageBytes(
  filename: string,
): Promise<{ bytes: Uint8Array; mediaType: string }> {
  if (!SAFE_FILENAME.test(filename)) {
    throw new AppError(400, 'Érvénytelen fájlnév.')
  }
  const rootDir = getUploadDir()
  const target = path.resolve(rootDir, filename)
  if (!target.startsWith(rootDir + path.sep)) {
    throw new AppError(400, 'Érvénytelen fájlnév.')
  }
  try {
    const bytes = await fs.readFile(target)
    return { bytes: new Uint8Array(bytes), mediaType: mediaTypeForFilename(filename) }
  } catch {
    throw new AppError(404, 'A kép nem található.')
  }
}

export async function copyStoredImage(filename: string | null | undefined): Promise<string | null> {
  if (!filename || !SAFE_FILENAME.test(filename)) return null
  const rootDir = getUploadDir()
  const source = path.resolve(rootDir, filename)
  if (!source.startsWith(rootDir + path.sep)) return null
  try {
    const ext = filename.slice(filename.lastIndexOf('.') + 1)
    const copyName = `${crypto.randomUUID()}.${ext}`
    const target = path.resolve(rootDir, copyName)
    await fs.copyFile(source, target)
    return copyName
  } catch {
    return null
  }
}

export async function deleteStoredImage(filename: string | null | undefined): Promise<void> {
  if (!filename || !SAFE_FILENAME.test(filename)) return
  const rootDir = getUploadDir()
  const target = path.resolve(rootDir, filename)
  if (!target.startsWith(rootDir + path.sep)) return
  await fs.rm(target, { force: true }).catch(() => {})
}
