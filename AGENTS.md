# Receptesch

Bun + TanStack Start + Drizzle ORM (PostgreSQL) + Nitro + Streamable HTTP MCP (`/mcp`).

## Commands

- `bun run dev` — local dev server (`:3000`)
- `bun run typecheck` — `tsc --noEmit`
- `bun test` — unit + Postgres integration tests
- `bun run build` — Vite 8 + Nitro Bun production build
- `bun run db:generate` / `bun run db:migrate` / `bun run db:seed` — Drizzle schema & migrations (`drizzle/`)

## Layout

- `src/db/` — Drizzle schema (`schema.ts`), connection (`index.ts`), migrations (`migrate.ts`)
- `src/server/` — domain logic (`recipes.ts`, `taxonomy.ts`, `auth.ts`, `admin.ts`, `mcp.ts`, `uploads.ts`) and `createServerFn` wrappers (`*.functions.ts`)
- `src/lib/` — shared Zod schemas (`schemas.ts`), DTO types (`types.ts`), client cache (`clientCache.ts`), DAG/portion/ingredient-linker helpers
- `src/routes/` — TanStack Router file-based routes (`routeTree.gen.ts` is auto-generated)
- `src/components/` — UI components (`RecipeForm.tsx`, `RecipeDetailView.tsx`, `CookModePanel.tsx`, `TimerDock.tsx`, `MermaidRenderer.tsx`)
- `flake.nix` — Nix package (`receptesch` + `receptesch-migrate`); deployed to `iron` (`~/src/infra/hosts/iron/receptesch.nix`)

## TanStack Start / Router Pointers

- **Docs:** https://tanstack.com/start/latest/docs/framework/react/guide/authentication · https://tanstack.com/start/latest/docs/framework/react/guide/server-functions · https://tanstack.com/router/latest/docs/framework/react/guide/data-loading · https://tanstack.com/router/latest/docs/framework/react/guide/preloading
- **Auth & `beforeLoad`:** `__root.tsx` loads `context.auth` once via `getCachedAuthState()` (`src/lib/clientCache.ts`, bypassed on SSR). Protected routes read `context.auth.user` synchronously in `beforeLoad` — don't call uncached server functions in `beforeLoad` (it runs on every navigation & hover preload).
- **Loaders & caching:** Route loaders are isomorphic (in-process on SSR, HTTP RPC on client nav). Prefer a single `GET` server function per route + `src/lib/clientCache.ts` (invalidate on mutations and call `router.invalidate()`).
- **Flat-route nesting:** Use a trailing `_` on sibling routes to opt out of parent layout nesting (e.g. `recipes.$id_.edit.tsx` alongside `recipes.$id.tsx`).
