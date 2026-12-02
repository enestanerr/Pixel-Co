"""Text helpers for the stock report."""

from . import common


def format_quantity(quantity: int) -> str:
    if quantity <= common.LOW_STOCK_THRESHOLD:
        return f"{quantity} (low)"
    return str(quantity)
