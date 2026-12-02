from fastapi import APIRouter, Depends, HTTPException

from app.db import get_conn
from app.deps import get_current_user
from app.schemas import NoteIn, NoteOut, TitleIn
from app.services.notify import send_event
from app.services.summarize import suggest_title, summarize

router = APIRouter(prefix="/notes")


@router.get("/", response_model=list[NoteOut])
def list_notes(user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        return conn.execute("SELECT id, title, body, summary FROM notes WHERE owner_id = %s", (user["id"],)).fetchall()


@router.get("/search", response_model=list[NoteOut])
def search_notes(q: str, user: dict = Depends(get_current_user)):
    pattern = f"%{q}%"
    with get_conn() as conn:
        return conn.execute(
            "SELECT id, title, body, summary FROM notes WHERE owner_id = %s AND title ILIKE %s",
            (user["id"], pattern),
        ).fetchall()


@router.post("/", response_model=NoteOut, status_code=201)
def create_note(note: NoteIn, user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        row = conn.execute(
            "INSERT INTO notes (owner_id, title, body) VALUES (%s, %s, %s) RETURNING id, title, body, summary",
            (user["id"], note.title, note.body),
        ).fetchone()
    send_event("note.created", {"id": row["id"]})
    return row


@router.post("/suggest-title")
def suggest(payload: TitleIn, user: dict = Depends(get_current_user)):
    return {"title": suggest_title(payload.body)}


@router.delete("/{note_id}", status_code=204)
def delete_note(note_id: int, user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        conn.execute("DELETE FROM notes WHERE id = %s AND owner_id = %s", (note_id, user["id"]))


@router.post("/{note_id}/summary", response_model=NoteOut)
def summarize_note(note_id: int, user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        note = conn.execute(
            "SELECT id, body FROM notes WHERE id = %s AND owner_id = %s", (note_id, user["id"])
        ).fetchone()
        if note is None:
            raise HTTPException(status_code=404, detail="Note not found")
        summary = summarize(note["body"])
        return conn.execute(
            "UPDATE notes SET summary = %s WHERE id = %s AND owner_id = %s RETURNING id, title, body, summary",
            (summary, note_id, user["id"]),
        ).fetchone()
