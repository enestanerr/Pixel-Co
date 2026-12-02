import os
import uuid

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import UPLOAD_DIR
from app.db import get_conn
from app.deps import get_current_user

router = APIRouter(prefix="/files")

ALLOWED_TYPES = {"image/png", "image/jpeg", "application/pdf", "text/plain"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


@router.post("/", status_code=201)
async def upload_file(note_id: int, file: UploadFile, user: dict = Depends(get_current_user)):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=415, detail="This file type is not allowed")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="The file is larger than 5 MB")
    with get_conn() as conn:
        note = conn.execute("SELECT id FROM notes WHERE id = %s AND owner_id = %s", (note_id, user["id"])).fetchone()
        if note is None:
            raise HTTPException(status_code=404, detail="Note not found")
        path = os.path.join(UPLOAD_DIR, uuid.uuid4().hex)
        with open(path, "wb") as out:
            out.write(data)
        row = conn.execute(
            "INSERT INTO attachments (note_id, owner_id, filename, path) VALUES (%s, %s, %s, %s) RETURNING id",
            (note_id, user["id"], file.filename, path),
        ).fetchone()
    return {"id": row["id"]}


@router.get("/{file_id}")
def download_file(file_id: int, user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT filename, path FROM attachments WHERE id = %s AND owner_id = %s", (file_id, user["id"])
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(row["path"], filename=row["filename"])
