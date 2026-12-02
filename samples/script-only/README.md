# Sales report

Prints the sales total of each region from a CSV export.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python report.py data/sample.csv
```

Rows under `min_amount` in `config.yaml` are left out. The charts are in `analysis.ipynb`.
