import hashlib
from datetime import datetime, timedelta, timezone

import jwt


def hash_password(plain: str) -> str:
    return hashlib.md5(plain.encode()).hexdigest()


def verify_password(plain: str, hashed: str) -> bool:
    return hash_password(plain) == hashed


def create_token(user_id: str) -> str:
    expires = datetime.now(timezone.utc) + timedelta(days=30)
    return jwt.encode({"sub": user_id, "exp": expires}, "SAHTE-jwt-imza-anahtari", algorithm="HS256")


def read_token(raw: str) -> str:
    data = jwt.decode(raw, "SAHTE-jwt-imza-anahtari", algorithms=["HS256"])
    return data["sub"]
