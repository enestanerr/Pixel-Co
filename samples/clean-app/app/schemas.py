from pydantic import BaseModel, Field


class NoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(max_length=20_000)


class NoteOut(BaseModel):
    id: int
    title: str
    body: str
    summary: str | None = None


class TitleIn(BaseModel):
    body: str = Field(min_length=1, max_length=20_000)


class ImportIn(BaseModel):
    text: str = Field(min_length=1, max_length=100_000)
