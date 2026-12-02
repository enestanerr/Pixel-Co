from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user
from ..models import Order, OrderItem, Product, User
from ..schemas import OrderIn, OrderOut
from ..services.pricing import order_total

router = APIRouter(tags=["orders"])


def _out(order: Order) -> OrderOut:
    return OrderOut(id=order.id, status=order.status, total=order_total(order.items))


@router.get("/", response_model=list[OrderOut])
def list_orders(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    orders = db.scalars(select(Order).where(Order.user_id == user.id).order_by(Order.id))
    return [_out(order) for order in orders]


@router.post("/", response_model=OrderOut, status_code=201)
def place_order(
    payload: OrderIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    order = Order(user_id=user.id)
    for line in payload.items:
        product = db.get(Product, line.product_id)
        if product is None or product.stock < line.quantity:
            raise HTTPException(status_code=409, detail=f"Product {line.product_id} is sold out")
        product.stock -= line.quantity
        order.items.append(
            OrderItem(product=product, quantity=line.quantity, unit_price=product.price)
        )
    db.add(order)
    db.commit()
    return _out(order)


@router.get("/{order_id}", response_model=OrderOut)
def get_order(order_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    order = db.get(Order, order_id)
    if order is None or order.user_id != user.id:
        raise HTTPException(status_code=404, detail="Order not found")
    return _out(order)
