.PHONY: run test migrate

run:
	uv run uvicorn app.main:app --reload

test:
	uv run pytest -q

migrate:
	uv run alembic upgrade head
