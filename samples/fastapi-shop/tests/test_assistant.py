from types import SimpleNamespace

from app.services import assistant


class FakeMessages:
    def __init__(self):
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        text = SimpleNamespace(type="text", text=" A sturdy stoneware mug. ")
        return SimpleNamespace(content=[text])


class FakeAnthropic:
    instances = []

    def __init__(self, api_key):
        self.api_key = api_key
        self.messages = FakeMessages()
        FakeAnthropic.instances.append(self)


def test_description_comes_from_claude(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(assistant.anthropic, "Anthropic", FakeAnthropic)

    text = assistant.suggest_description("Mug", ["stoneware"])

    assert text == "A sturdy stoneware mug."
    fake = FakeAnthropic.instances[-1]
    assert fake.api_key == "test-key"
    call = fake.messages.calls[0]
    assert call["model"] == "claude-sonnet-4-5"
    assert "stoneware" in call["messages"][0]["content"]
