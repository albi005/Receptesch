# Receptesch (Bun + TanStack Start + Drizzle Rewrite)

Full-stack SSR recipe book application built with **Bun**, **TanStack Start**, **Drizzle ORM** (`drizzle-orm/bun-sql`), **PostgreSQL 17**, **AuthSCH OIDC** (`openid-client` v6), and **Model Context Protocol** (`@modelcontextprotocol/server`).

## Features

- **SSR & OpenGraph previews:** Server-rendered recipe catalog and detail pages with OpenGraph meta tags for public recipes (and `noindex` for private ones).
- **Private Recipes:** Authors can mark any recipe as **Privát** (visible only to the author and admins; excluded from public search, toplist, recent, random, and counts).
- **Interactive Cooking Mode & Timers (`#3`):** DAG step flowchart (Mermaid), synchronized checklist, and one-click countdown timers per timed step with a persistent floating timer dock, Web Audio chime, and Browser Notifications.
- **MCP Integration (`#1`):** Personal access tokens managed in `/profile` with ready-to-copy agent setup instructions, backed by a stateless Streamable HTTP MCP endpoint at `/mcp` (`list_categories_and_tags`, `search_recipes`, `get_recipe`, `create_recipe`, `update_recipe`, `delete_recipe`).
- **Portion Calculator & Shopping List:** Metric auto-conversion (`g`/`kg`, `ml`/`dl`/`l`), smart rounding, and Markdown/plain-text shopping list export.
- **AuthSCH OIDC + Live Sessions:** Standards-compliant OIDC via `openid-client` v6 with DB-backed sessions (live enforcement of role/disabled status changes) and optional local dev login (`DEV_AUTH=true`).

## Quick Start

### 1. Start PostgreSQL

```bash
docker compose up -d
```

### 2. Configure Environment (`.env`)

```env
DATABASE_URL=postgres://receptesch:receptesch@localhost:5432/receptesch
RECEPTESCH_BASEURL=http://localhost:3000
RECEPTESCH_AUTHSCH_ID=YOUR_CLIENT_ID
RECEPTESCH_AUTHSCH_KEY=YOUR_CLIENT_SECRET
# Optional for local dev without AuthSCH credentials:
DEV_AUTH=true
```

### 3. Migrate, Seed & Run

```bash
bun install
bun run db:migrate
bun run db:seed -- --dev
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Tests & Production Build

```bash
bun test
bun run build
bun run typecheck
```
