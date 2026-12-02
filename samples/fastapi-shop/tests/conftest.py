from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.config import get_settings
from app.db import Base, get_db
from app.main import app
from app.models import Product, User
from app.security import create_token, hash_password


@pytest.fixture(autouse=True)
def shop_settings(monkeypatch):
    monkeypatch.setenv("SHOP_SECRET_KEY", "test-only-secret")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture()
def db():
    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        session.add_all([
            User(email="admin@shop.test", hashed_password=hash_password("admin-pass"), is_admin=True),
            User(email="buyer@shop.test", hashed_password=hash_password("buyer-pass")),
            Product(sku="MUG-01", name="Mug", price=Decimal("8.00"), stock=10),
            Product(sku="TEE-02", name="T-shirt", price=Decimal("19.00"), stock=2),
        ])
        session.commit()
        yield session


@pytest.fixture()
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


def _bearer(db, email):
    user = db.scalar(select(User).where(User.email == email))
    return {"Authorization": f"Bearer {create_token(user.id)}"}


@pytest.fixture()
def admin_headers(db):
    return _bearer(db, "admin@shop.test")


@pytest.fixture()
def buyer_headers(db):
    return _bearer(db, "buyer@shop.test")
