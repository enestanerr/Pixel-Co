import secrets
from contextlib import contextmanager

from app.routers import auth
from app.security import create_token, hash_password, read_token, verify_password


class _NoUsers:
    def execute(self, *args):
        return self

    def fetchone(self):
        return None


@contextmanager
def _no_users():
    yield _NoUsers()


def test_password_round_trip():
    hashed = hash_password("SAHTE-parola-uzun")
    assert hashed != "SAHTE-parola-uzun"
    assert verify_password("SAHTE-parola-uzun", hashed)
    assert not verify_password("wrong", hashed)


def test_token_round_trip():
    issued = create_token("42")
    assert read_token(issued) == "42"


def test_login_is_rate_limited(client, monkeypatch):
    monkeypatch.setattr(auth, "get_conn", _no_users)
    form = {"username": "ada@example.test"}
    form["password"] = secrets.token_hex(8)
    codes = [client.post("/auth/login", data=form).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]
