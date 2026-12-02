from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.config import APP_ENV
from app.deps import limiter
from app.routers import auth, files, imports, notes

app = FastAPI(title="NoteBox", debug=APP_ENV == "development")
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth.router)
app.include_router(notes.router)
app.include_router(files.router)
app.include_router(imports.router)


@app.get("/health")
def health():
    return {"status": "ok"}
