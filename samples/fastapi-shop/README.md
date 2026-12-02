# Demo Shop API

Backend of a small web shop: a product catalogue, orders for signed-in customers and
product descriptions written by Claude.

## Setup

Needs Python 3.11 or newer and [uv](https://docs.astral.sh/uv/).

```bash
uv sync
cp .env.example .env
uv run alembic upgrade head
```

Then put your own `SHOP_SECRET_KEY` and `ANTHROPIC_API_KEY` into `.env`.

## Run

```bash
uv run uvicorn app.main:app --reload
```

The interactive API docs are at http://127.0.0.1:8000/docs.

## Test

```bash
uv run pytest
```

## API

| Method | Path | Sign-in |
| --- | --- | --- |
| GET | `/products/`, `/products/{id}` | no |
| POST | `/products/` | admin |
| POST | `/products/{id}/description` | yes |
| GET, POST | `/orders/` | yes |
| GET | `/orders/{id}` | yes |
| POST | `/token` | no |

Get a token first, then send it as a bearer header:

```http
POST /token
Content-Type: application/json

{"email": "admin@shop.test", "password": "..."}
```
