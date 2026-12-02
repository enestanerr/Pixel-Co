from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user
from ..models import Product, User
from ..schemas import DescriptionIn, DescriptionOut, ProductIn, ProductOut
from ..services.assistant import suggest_description

router = APIRouter(tags=["products"])


@router.get("/", response_model=list[ProductOut])
def list_products(db: Session = Depends(get_db)):
    return db.scalars(select(Product).order_by(Product.id)).all()


@router.get("/{product_id}", response_model=ProductOut)
def get_product(product_id: int, db: Session = Depends(get_db)):
    product = db.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


@router.post("/", response_model=ProductOut, status_code=201)
def create_product(
    payload: ProductIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can add products")
    product = Product(**payload.model_dump())
    db.add(product)
    db.commit()
    return product


@router.post("/{product_id}/description", response_model=DescriptionOut)
def write_description(
    product_id: int,
    payload: DescriptionIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    product = get_product(product_id, db)
    return DescriptionOut(description=suggest_description(product.name, payload.keywords))
