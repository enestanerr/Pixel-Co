import requests

from app.config import NOTIFY_WEBHOOK_URL


def send_event(kind: str, data: dict) -> None:
    if NOTIFY_WEBHOOK_URL:
        requests.post(NOTIFY_WEBHOOK_URL, json={"event": kind, "data": data}, timeout=5)
