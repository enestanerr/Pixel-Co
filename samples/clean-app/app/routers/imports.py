import yaml
from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError

from app.db import get_conn
from app.deps import get_current_user
from app.schemas import ImportIn, NoteIn

router = APIRouter(prefix="/import")


@router.post("/")
def import_notes(payload: ImportIn, user: dict = Depends(get_current_user)):
    try:
        items = [NoteIn.model_validate(item) for item in yaml.safe_load(payload.text) or []]
    except (yaml.YAMLError, ValidationError, TypeError) as error:
        raise HTTPException(status_code=400, detail="The text is not a list of notes") from error
    with get_conn() as conn:
        for item in items:
            conn.execute(
                "INSERT INTO notes (owner_id, title, body) VALUES (%s, %s, %s)",
                (user["id"], item.title, item.body),
            )
    return {"imported": len(items)}
