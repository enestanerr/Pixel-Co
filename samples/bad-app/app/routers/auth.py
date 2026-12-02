from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import OAuth2PasswordRequestForm

from app.db import get_conn
from app.security import create_token, hash_password, verify_password

router = APIRouter(prefix="/auth")


@router.post("/login")
def login(form: Annotated[OAuth2PasswordRequestForm, Depends()], response: Response):
    with get_conn() as conn:
        user = conn.execute("SELECT id, password_hash FROM users WHERE email = %s", (form.username,)).fetchone()
    if user is None or not verify_password(form.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Wrong email or password")
    session = create_token(str(user["id"]))
    response.set_cookie("session", session)
    return {"access_token": session}


@router.post("/register", status_code=201)
def register(form: Annotated[OAuth2PasswordRequestForm, Depends()]):
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO users (email, password_hash) VALUES (%s, %s)",
            (form.username, hash_password(form.password)),
        )
    return {"ok": True}
