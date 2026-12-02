from fastapi import Depends, FastAPI, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .routers import orders, products
from .schemas import LoginIn, TokenOut
from .security import create_token, verify_password

app = FastAPI(title="Demo Shop API", version="0.3.0")

app.include_router(products.router, prefix="/products")
app.include_router(orders.router, prefix="/orders")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/token", response_model=TokenOut)
def login(payload: LoginIn, db: Session = Depends(get_db)) -> TokenOut:
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Wrong email or password")
    return TokenOut(access_token=create_token(user.id))
