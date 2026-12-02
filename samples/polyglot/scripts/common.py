"""Configuration and a small HTTP client shared by the scripts."""

import json
import os
from dataclasses import dataclass
from pathlib import Path

import requests

CONFIG_PATH = Path(__file__).with_name("config.json")
LOW_STOCK_THRESHOLD = 5


@dataclass(frozen=True)
class Config:
    api_base_url: str
    timeout_seconds: float


def load_config(path: Path = CONFIG_PATH) -> Config:
    data = json.loads(path.read_text(encoding="utf-8"))
    return Config(
        api_base_url=os.environ.get("API_BASE_URL", data["api_base_url"]).rstrip("/"),
        timeout_seconds=float(data["timeout_seconds"]),
    )


def api_get(config: Config, path: str) -> list:
    response = requests.get(config.api_base_url + path, timeout=config.timeout_seconds)
    response.raise_for_status()
    return response.json()


def api_post(config: Config, path: str, payload: dict) -> dict:
    response = requests.post(config.api_base_url + path, json=payload, timeout=config.timeout_seconds)
    response.raise_for_status()
    return response.json()
