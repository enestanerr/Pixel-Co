from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from app.config import get_settings

SESSION_LIFETIME = timedelta(hours=12)


def hash_password(plain: str) -> str:
    return bcrypt.hashpw(plain.encode(), bcrypt.gensalt()).decode()


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode(), hashed.encode())


def create_token(user_id: str) -> str:
    expires = datetime.now(timezone.utc) + SESSION_LIFETIME
    return jwt.encode({"sub": user_id, "exp": expires}, get_settings().jwt_key, algorithm="HS256")


def read_token(raw: str) -> str:
    data = jwt.decode(raw, get_settings().jwt_key, algorithms=["HS256"])
    return data["sub"]
