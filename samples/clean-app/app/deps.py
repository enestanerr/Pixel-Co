from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.db import get_conn
from app.security import read_token

oauth2_scheme = OAuth2PasswordBearer("/auth/login")
limiter = Limiter(key_func=get_remote_address)


def get_current_user(bearer: Annotated[str, Depends(oauth2_scheme)]) -> dict:
    try:
        user_id = read_token(bearer)
    except Exception as error:
        raise HTTPException(status_code=401, detail="Invalid sign-in") from error
    with get_conn() as conn:
        user = conn.execute("SELECT id, email FROM users WHERE id = %s", (user_id,)).fetchone()
    if user is None:
        raise HTTPException(status_code=401, detail="Unknown user")
    return user
