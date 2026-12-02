from pydantic import BaseModel


class NoteIn(BaseModel):
    title: str
    body: str


class NoteOut(BaseModel):
    id: int
    title: str
    body: str
    summary: str | None = None
