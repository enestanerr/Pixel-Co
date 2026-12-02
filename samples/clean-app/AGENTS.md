# Notes for coding agents

- The backend is FastAPI in `app/`, one router per URL prefix in `app/routers/`.
- Every SQL statement takes `%s` parameters; never build SQL text from values.
- Every route but `/health`, `/auth/login` and `/auth/register` takes `Depends(get_current_user)`.
- A new table gets row level security and a policy, in a new migration under `supabase/migrations/`.
- Settings come from the environment (`app/config.py`); add each new variable to `.env.example`.
- Run `uv run ruff check .`, `uv run mypy app` and `uv run pytest` before you finish.
