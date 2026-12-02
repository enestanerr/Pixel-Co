"""Creates a few demo items through the API: python -m scripts.seed_items"""

import os
import sys

from scripts.common import api_post, load_config

DEMO_ITEMS = [
    {"name": "Notebook", "quantity": 12},
    {"name": "Pencil", "quantity": 40},
    {"name": "Eraser", "quantity": 3},
]


def main() -> int:
    dry_run = os.environ.get("SEED_DRY_RUN") is not None
    config = load_config()
    for item in DEMO_ITEMS:
        if dry_run:
            print(f"would create {item['name']}")
            continue
        created = api_post(config, "/items", item)
        print(f"created item {created['id']}: {created['name']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
