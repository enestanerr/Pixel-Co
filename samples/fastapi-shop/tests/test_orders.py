from decimal import Decimal

from app.models import OrderItem
from app.services.pricing import order_total


def test_order_total_rounds_to_cents():
    items = [
        OrderItem(product_id=1, quantity=3, unit_price=Decimal("0.333")),
        OrderItem(product_id=2, quantity=1, unit_price=Decimal("5.00")),
    ]
    assert order_total(items) == Decimal("6.00")


def test_orders_need_sign_in(client):
    assert client.get("/orders/").status_code == 401


def test_placing_an_order_takes_stock(client, buyer_headers):
    order = {"items": [{"product_id": 1, "quantity": 2}]}
    response = client.post("/orders/", json=order, headers=buyer_headers)
    assert response.status_code == 201
    assert response.json()["total"] == "16.00"
    assert client.get("/products/1").json()["stock"] == 8
    assert len(client.get("/orders/", headers=buyer_headers).json()) == 1


def test_cannot_order_more_than_in_stock(client, buyer_headers):
    order = {"items": [{"product_id": 2, "quantity": 3}]}
    response = client.post("/orders/", json=order, headers=buyer_headers)
    assert response.status_code == 409
