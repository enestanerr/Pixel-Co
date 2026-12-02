from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers import auth, files, imports, notes

app = FastAPI(title="NoteBox", debug=True)

app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

app.include_router(auth.router)
app.include_router(notes.router)
app.include_router(files.router)
app.include_router(imports.router)


@app.get("/health")
def health():
    return {"status": "ok"}
