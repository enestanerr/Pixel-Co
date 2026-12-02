import os

from fastapi import APIRouter, Depends, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import UPLOAD_DIR
from app.db import get_conn
from app.deps import get_current_user

router = APIRouter(prefix="/files")


@router.post("/", status_code=201)
async def upload_file(note_id: int, file: UploadFile, user: dict = Depends(get_current_user)):
    path = os.path.join(UPLOAD_DIR, file.filename)
    with open(path, "wb") as out:
        out.write(await file.read())
    with get_conn() as conn:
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
