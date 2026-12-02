from collections.abc import Iterable
from decimal import Decimal

from ..models import OrderItem

CENT = Decimal("0.01")


def order_total(items: Iterable[OrderItem]) -> Decimal:
    """Sum of the order lines, rounded to cents."""
    total = sum((item.unit_price * item.quantity for item in items), Decimal("0"))
    return total.quantize(CENT)
