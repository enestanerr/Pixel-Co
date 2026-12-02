import base64
import hashlib
import hmac
import time

from .config import get_settings

_SALT = b"demo-shop"


def hash_password(password: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), _SALT, 100_000).hex()


def verify_password(password: str, hashed: str) -> bool:
    return hmac.compare_digest(hash_password(password), hashed)


def _sign(payload: str) -> str:
    key = get_settings().secret_key.encode()
    return hmac.new(key, payload.encode(), hashlib.sha256).hexdigest()


def create_token(user_id: int) -> str:
    expires = int(time.time()) + get_settings().token_ttl_minutes * 60
    payload = f"{user_id}:{expires}"
    return base64.urlsafe_b64encode(f"{payload}:{_sign(payload)}".encode()).decode()


def read_token(token: str) -> int | None:
    """The user id in a valid, unexpired token; None for anything else."""
    try:
        user_id, expires, signature = base64.urlsafe_b64decode(token).decode().split(":")
    except ValueError:
        return None
    if not hmac.compare_digest(signature, _sign(f"{user_id}:{expires}")):
        return None
    if int(expires) < time.time():
        return None
    return int(user_id)
