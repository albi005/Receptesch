import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { categories, db, mcpTokens, recipes, sessions, users } from '~/db'
import { seedTaxonomy } from '~/db/seed'
import { updateUserRole, updateUserStatus } from '~/server/admin'
import {
  createSessionForUser,
  getUserFromSessionToken,
  toUserDto,
} from '~/server/auth'
import { createMcpServerForUser } from '~/server/mcp'
import {
  createMcpTokenForUser,
  revokeMcpTokenForUser,
  verifyMcpBearerToken,
} from '~/server/mcpTokens'
import {
  createRecipe,
  deleteRecipe,
  forkRecipe,
  getRecipeById,
  searchRecipes,
  setRecipePrivacy,
  starRecipe,
} from '~/server/recipes'
import { listCategories } from '~/server/taxonomy'
import { detectImageExtension, storeImageFromUrl } from '~/server/uploads'
import type { UserDto } from '~/lib/types'

let alice: UserDto
let bob: UserDto
let adminUser: UserDto
let categoryId: number
const createdUserIds: number[] = []
const createdRecipeIds: number[] = []

async function createTestUser(prefix: string, role: 'USER' | 'ADMIN' = 'USER'): Promise<UserDto> {
  const uniq = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const [row] = await db
    .insert(users)
    .values({
      externalId: `ext_${uniq}`,
      username: uniq.slice(0, 32),
      displayName: `Test ${prefix}`,
      email: `${uniq}@test.local`,
      role,
      enabled: true,
    })
    .returning()
  createdUserIds.push(row.id)
  return toUserDto(row)
}

beforeAll(async () => {
  await seedTaxonomy()
  const cats = await db.select().from(categories).limit(1)
  categoryId = cats[0].id
  alice = await createTestUser('alice', 'USER')
  bob = await createTestUser('bob', 'USER')
  adminUser = await createTestUser('adm', 'ADMIN')
})

afterAll(async () => {
  for (const rid of createdRecipeIds) {
    await db.delete(recipes).where(eq(recipes.id, rid)).catch(() => {})
  }
  for (const uid of createdUserIds) {
    await db.delete(mcpTokens).where(eq(mcpTokens.userId, uid)).catch(() => {})
    await db.delete(sessions).where(eq(sessions.userId, uid)).catch(() => {})
    await db.delete(users).where(eq(users.id, uid)).catch(() => {})
  }
})

describe('Private recipes visibility & starring', () => {
  test('private recipe is visible to author & admin, hidden from anonymous & other users', async () => {
    const priv = await createRecipe(
      {
        title: 'Alice titkos receptje',
        description: 'Csak Alice láthatja',
        baseServings: 2,
        prepTimeMin: 5,
        cookTimeMin: 10,
        difficulty: 'EASY',
        isPrivate: true,
        categoryId,
        tagIds: [],
        ingredients: [{ name: 'Alma', amount: 2, unit: 'DB', scalable: true }],
        steps: [{ stepNumber: 1, title: 'Mosás', description: '', durationMin: 2, dependsOn: [] }],
      },
      alice,
    )
    createdRecipeIds.push(priv.id)
    expect(priv.isPrivate).toBe(true)

    // Author & admin can read by ID
    expect((await getRecipeById(priv.id, alice)).id).toBe(priv.id)
    expect((await getRecipeById(priv.id, adminUser)).id).toBe(priv.id)

    // Anonymous and Bob get 404
    await expect(getRecipeById(priv.id, null)).rejects.toThrow(/nem található/)
    await expect(getRecipeById(priv.id, bob)).rejects.toThrow(/nem található/)

    // Search visibility
    const anonSearch = await searchRecipes({ q: 'Alice titkos receptje' }, null)
    expect(anonSearch.items.some((r) => r.id === priv.id)).toBe(false)

    const bobSearch = await searchRecipes({ q: 'Alice titkos receptje' }, bob)
    expect(bobSearch.items.some((r) => r.id === priv.id)).toBe(false)

    const aliceSearch = await searchRecipes({ q: 'Alice titkos receptje', visibility: 'PRIVATE' }, alice)
    expect(aliceSearch.items.some((r) => r.id === priv.id)).toBe(true)

    // Category count respects visibility
    const catsAnon = await listCategories(null)
    const catsAlice = await listCategories(alice)
    const anonCount = catsAnon.find((c) => c.id === categoryId)!.recipeCount
    const aliceCount = catsAlice.find((c) => c.id === categoryId)!.recipeCount
    expect(aliceCount).toBeGreaterThanOrEqual(anonCount + 1)

    // Flipping to public makes it visible to Bob
    const madePublic = await setRecipePrivacy(priv.id, false, alice)
    expect(madePublic.isPrivate).toBe(false)
    expect((await getRecipeById(priv.id, bob)).id).toBe(priv.id)

    // Concurrent idempotent starring never fails
    const [s1, s2] = await Promise.all([starRecipe(priv.id, bob), starRecipe(priv.id, bob)])
    expect(s1.starred).toBe(true)
    expect(s2.starCount).toBe(1)

    await deleteRecipe(priv.id, alice)
  })
})

describe('Live session revocation on admin demotion/disable', () => {
  test('demoting or disabling a user immediately revokes their active session', async () => {
    const tempAdmin = await createTestUser('tempadm', 'ADMIN')
    const token = await createSessionForUser(tempAdmin.id)
    const resolved = await getUserFromSessionToken(token)
    expect(resolved?.role).toBe('ADMIN')

    // Demoting revokes sessions
    await updateUserRole(tempAdmin.id, 'USER')
    expect(await getUserFromSessionToken(token)).toBeNull()

    // New session revoked upon disabling
    const token2 = await createSessionForUser(tempAdmin.id)
    expect((await getUserFromSessionToken(token2))?.role).toBe('USER')
    await updateUserStatus(tempAdmin.id, false, adminUser.id)
    expect(await getUserFromSessionToken(token2)).toBeNull()
  })
})

describe('MCP tokens and Streamable HTTP server', () => {
  test('creates PAT, authenticates MCP tool calls end-to-end, and revokes PAT', async () => {
    const created = await createMcpTokenForUser(alice.id, 'Test Agent')
    expect(created.token.startsWith('rcp_')).toBe(true)

    const verified = await verifyMcpBearerToken(`Bearer ${created.token}`)
    expect(verified?.id).toBe(alice.id)
    expect(await verifyMcpBearerToken('Bearer rcp_invalid')).toBeNull()

    const { transport } = await createMcpServerForUser(alice, { baseUrl: 'http://localhost:3000' })

    // 1. tools/list
    const listReq = new Request('http://localhost:3000/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    const listRes = await transport.handleRequest(listReq)
    expect(listRes.status).toBe(200)
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } }
    const toolNames = listJson.result.tools.map((t) => t.name)
    expect(toolNames).toContain('list_categories_and_tags')
    expect(toolNames).toContain('create_recipe')
    expect(toolNames).toContain('search_recipes')

    // 2. create_recipe via MCP (private, with multiple sources)
    const { transport: t2 } = await createMcpServerForUser(alice, { baseUrl: 'http://localhost:3000' })
    const createReq = new Request('http://localhost:3000/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'create_recipe',
          arguments: {
            title: 'MCP Teszt Tészta',
            description: 'Ügynök által hozzáadva',
            categoryId,
            isPrivate: true,
            sources: [
              { url: 'https://www.nosalty.hu/recept/mcp-teszt' },
              { label: 'Nagymama receptfüzete', url: null },
            ],
            ingredients: [{ name: 'Tészta', amount: 200, unit: 'G', scalable: true }],
            steps: [{ stepNumber: 1, title: 'Főzés', description: 'Forró vízben', durationMin: 8, dependsOn: [] }],
          },
        },
      }),
    })
    const createRes = await t2.handleRequest(createReq)
    expect(createRes.status).toBe(200)
    const createJson = (await createRes.json()) as {
      result: {
        structuredContent: {
          id: number
          webUrl: string
          isPrivate: boolean
          sources: Array<{ label: string | null; url: string | null }>
        }
      }
    }
    const mcpRecipeId = createJson.result.structuredContent.id
    createdRecipeIds.push(mcpRecipeId)
    expect(createJson.result.structuredContent.isPrivate).toBe(true)
    expect(createJson.result.structuredContent.webUrl).toBe(`http://localhost:3000/recipes/${mcpRecipeId}`)
    expect(createJson.result.structuredContent.sources).toHaveLength(2)
    expect(createJson.result.structuredContent.sources[0].url).toBe('https://www.nosalty.hu/recept/mcp-teszt')
    expect(createJson.result.structuredContent.sources[1].label).toBe('Nagymama receptfüzete')

    // Search matches source URL/label
    const sourceSearch = await searchRecipes({ q: 'mcp-teszt' }, alice)
    expect(sourceSearch.items.some((r) => r.id === mcpRecipeId)).toBe(true)

    // Forking preserves sources
    const forkedMcp = await forkRecipe(mcpRecipeId, alice)
    createdRecipeIds.push(forkedMcp.id)
    expect(forkedMcp.sources).toHaveLength(2)
    expect(forkedMcp.sources[0].url).toBe('https://www.nosalty.hu/recept/mcp-teszt')
    await deleteRecipe(forkedMcp.id, alice)

    // Clean up recipe & revoke token
    await deleteRecipe(mcpRecipeId, alice)
    await revokeMcpTokenForUser(alice.id, created.id)
    expect(await verifyMcpBearerToken(`Bearer ${created.token}`)).toBeNull()
  })
})

describe('Step-ingredient bidirectional links & partial amounts', () => {
  test('persists step-ingredient links with partial amounts/notes and preserves them on fork', async () => {
    const recipe = await createRecipe(
      {
        title: 'Sütés kettéosztott vajjal',
        description: 'Teszt részmennyiséges lépés-hozzávaló linkekre',
        baseServings: 4,
        prepTimeMin: 10,
        cookTimeMin: 20,
        difficulty: 'MEDIUM',
        isPrivate: false,
        categoryId,
        tagIds: [],
        ingredients: [
          { name: 'Vaj', amount: 200, unit: 'G', scalable: true },
          { name: 'Liszt', amount: 300, unit: 'G', scalable: true },
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Tészta összeállítása',
            description: 'Morzsold el a vaj felét a liszttel.',
            durationMin: 5,
            dependsOn: [],
            ingredients: [
              { ingredientIndex: 0, amount: 100, note: 'fele' },
              { ingredientIndex: 1 },
            ],
          },
          {
            stepNumber: 2,
            title: 'Krém keverése',
            description: 'A maradék vajat keverd habosra.',
            durationMin: 5,
            dependsOn: [1],
            ingredients: [{ ingredientIndex: 0, amount: 100, note: 'maradék' }],
          },
        ],
      },
      alice,
    )
    createdRecipeIds.push(recipe.id)

    expect(recipe.steps[0].ingredients).toHaveLength(2)
    expect(recipe.steps[0].ingredients[0].ingredientId).toBe(recipe.ingredients[0].id)
    expect(recipe.steps[0].ingredients[0].amount).toBe(100)
    expect(recipe.steps[0].ingredients[0].note).toBe('fele')
    expect(recipe.steps[0].ingredients[1].amount).toBeNull()
    expect(recipe.steps[1].ingredients).toHaveLength(1)
    expect(recipe.steps[1].ingredients[0].note).toBe('maradék')

    const forked = await forkRecipe(recipe.id, bob)
    createdRecipeIds.push(forked.id)
    expect(forked.steps[0].ingredients).toHaveLength(2)
    expect(forked.steps[0].ingredients[0].ingredientId).toBe(forked.ingredients[0].id)
    expect(forked.steps[0].ingredients[0].amount).toBe(100)
    expect(forked.steps[0].ingredients[0].note).toBe('fele')

    await deleteRecipe(forked.id, bob)
    await deleteRecipe(recipe.id, alice)
  })
})

describe('Uploads validation', () => {
  test('detects JPEG/PNG/WebP magic bytes and blocks SSRF local URLs', async () => {
    expect(detectImageExtension(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg')
    expect(
      detectImageExtension(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('png')
    expect(detectImageExtension(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBeNull()

    await expect(storeImageFromUrl('http://127.0.0.1:8080/secret.png')).rejects.toThrow(
      /Belső hálózati URL/,
    )
    await expect(storeImageFromUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow(
      /Belső hálózati URL/,
    )
  })
})
