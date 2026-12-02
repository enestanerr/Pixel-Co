# Polyglot demo

An item service in Go (`main.go`, `internal/`) with Python helper scripts in `scripts/` that call it over HTTP.

## Server

```bash
go run .
```

`make build` writes the binary to `bin/`, and the `Dockerfile` builds a small image of the server.
Settings come from the environment; `.env.example` lists them.

## Scripts

Run the scripts from the repository root while the server is running:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m scripts.seed_items
python -m scripts.report
```

## Tests

```bash
make test
```
