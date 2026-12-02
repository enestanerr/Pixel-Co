"""Sales per region: reads a CSV export and prints a table of totals."""
import argparse
import csv
import os
from collections import defaultdict
from pathlib import Path

import yaml
from tabulate import tabulate


def load_config(path):
    with Path(path).open(encoding="utf-8") as f:
        return yaml.safe_load(f)


def totals_by_region(rows, min_amount):
    totals = defaultdict(float)
    for row in rows:
        amount = float(row["amount"])
        if amount >= min_amount:
            totals[row["region"]] += amount
    return sorted(totals.items())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_file", nargs="?", default="data/sample.csv")
    parser.add_argument("--config", default="config.yaml")
    args = parser.parse_args()

    config = load_config(args.config)
    currency = os.environ.get("REPORT_CURRENCY", config["currency"])
    with open(args.csv_file, newline="", encoding="utf-8") as f:
        rows = totals_by_region(csv.DictReader(f), config["min_amount"])
    print(tabulate(rows, headers=["Region", f"Total ({currency})"], floatfmt=".2f"))


if __name__ == "__main__":
    main()
