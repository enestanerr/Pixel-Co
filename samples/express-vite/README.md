# Notes demo

A small notes app in one pnpm workspace:

- `apps/server`: Express API in TypeScript; PostgreSQL through `pg` with plain SQL migrations.
- `apps/web`: Vite + React client.
- `packages/shared`: types and validation used by both, imported as `@demo/shared`.

## Getting started

```bash
pnpm install
cp .env.example .env
cp apps/web/.env.example apps/web/.env
docker compose up -d db
pnpm run dev
```

Before the first run, apply the files in `apps/server/migrations` with `pnpm --filter server migrate`.
The API listens on http://localhost:3000 and the client on http://localhost:5173.

## Checks

```bash
pnpm test
pnpm run build
```
