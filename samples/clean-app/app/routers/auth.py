from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import OAuth2PasswordRequestForm

from app.db import get_conn
from app.deps import limiter
from app.security import SESSION_LIFETIME, create_token, hash_password, verify_password

router = APIRouter(prefix="/auth")


@router.post("/login")
@limiter.limit("5/minute")
def login(request: Request, response: Response, form: Annotated[OAuth2PasswordRequestForm, Depends()]):
    with get_conn() as conn:
        user = conn.execute("SELECT id, password_hash FROM users WHERE email = %s", (form.username,)).fetchone()
    if user is None or not verify_password(form.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Wrong email or password")
    session = create_token(str(user["id"]))
    lifetime = int(SESSION_LIFETIME.total_seconds())
    response.set_cookie("session", session, max_age=lifetime, httponly=True, secure=True, samesite="lax")
    return {"access_token": session}


@router.post("/register", status_code=201)
@limiter.limit("5/minute")
def register(request: Request, form: Annotated[OAuth2PasswordRequestForm, Depends()]):
    if len(form.password) < 12:
        raise HTTPException(status_code=422, detail="Use at least 12 characters")
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO users (email, password_hash) VALUES (%s, %s)",
            (form.username, hash_password(form.password)),
        )
    return {"ok": True}
