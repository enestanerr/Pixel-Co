import yaml
from fastapi import APIRouter, Depends, Request

from app.db import get_conn
from app.deps import get_current_user

router = APIRouter(prefix="/import")


@router.post("/")
async def import_notes(request: Request, user: dict = Depends(get_current_user)):
    raw = (await request.body()).decode()
    items = yaml.load(raw)
    with get_conn() as conn:
        for item in items:
            conn.execute(
                "INSERT INTO notes (owner_id, title, body) VALUES (%s, %s, %s)",
                (user["id"], item["title"], item["body"]),
            )
    return {"imported": len(items)}
