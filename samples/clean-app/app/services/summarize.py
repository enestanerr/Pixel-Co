import anthropic

MODEL = "claude-haiku-4-5"


def _client() -> anthropic.Anthropic:
    # The SDK reads ANTHROPIC_API_KEY from the environment.
    return anthropic.Anthropic()


def summarize(text: str) -> str:
    client = _client()
    reply = client.messages.create(
        model=MODEL,
        max_tokens=300,
        system="Summarize the note in three short sentences.",
        messages=[{"role": "user", "content": text}],
    )
    return reply.content[0].text


def suggest_title(text: str) -> str:
    client = _client()
    reply = client.messages.create(
        model=MODEL,
        max_tokens=30,
        system="Reply with a title of at most six words for the note.",
        messages=[{"role": "user", "content": text}],
    )
    return reply.content[0].text.strip()
