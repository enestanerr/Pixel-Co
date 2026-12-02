# NoteBox

NoteBox keeps your notes in one place, stores files next to them and writes a short summary of each note with Claude.

## Setup

Needs Python 3.12, [uv](https://docs.astral.sh/uv/), Node.js 20 and the Supabase CLI.

```bash
uv sync
cp .env.example .env
npx supabase start
npx supabase db reset
uv run uvicorn app.main:app --reload
```

Fill in the empty values in `.env` first.

```bash
cd apps/web
npm install
npm run dev
```

## Test

```bash
uv run pytest
uv run ruff check .
uv run mypy app
```

## Configuration

| Variable | Used for |
| --- | --- |
| `APP_ENV` | `development` turns on the debug mode |
| `DATABASE_URL` | the PostgreSQL connection |
| `JWT_SECRET` | signs the session tokens |
| `ANTHROPIC_API_KEY` | read by the anthropic SDK for summaries and titles |
| `NOTIFY_WEBHOOK_URL` | optional webhook called for each new note |
| `UPLOAD_DIR` | where attachments are stored |
| `VITE_API_URL` | the API address for the web app (`apps/web/.env.example`) |

## Project structure

```text
app/            FastAPI backend
  routers/      one file per URL prefix
  services/     the webhook and the model calls
apps/web/       React and Vite frontend
supabase/       database migrations
tests/          pytest tests
```
