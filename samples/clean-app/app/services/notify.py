import requests

from app.config import get_settings


def send_event(kind: str, data: dict) -> None:
    url = get_settings().notify_webhook_url
    if url:
        requests.post(url, json={"event": kind, "data": data}, timeout=5)
