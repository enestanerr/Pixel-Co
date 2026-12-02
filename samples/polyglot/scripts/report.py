"""Prints a stock report of all items: python -m scripts.report"""

import os
import sys

from tabulate import tabulate

from scripts.common import api_get, load_config
from scripts.formatting import format_quantity


def main() -> int:
    config = load_config()
    limit = int(os.getenv("REPORT_LIMIT", "20"))
    items = api_get(config, "/items")[:limit]
    rows = [(item["id"], item["name"], format_quantity(item["quantity"])) for item in items]
    print(tabulate(rows, headers=["ID", "Name", "Quantity"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
