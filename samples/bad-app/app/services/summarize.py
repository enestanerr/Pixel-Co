import anthropic

# TODO: move the key to .env later
client = anthropic.Anthropic(api_key="sk-ant-api03-SAHTE-ornek-anahtar-0000000000")


def summarize(text: str) -> str:
    reply = client.messages.create(
        model="claude-haiku-4-5",
        max_tokens=300,
        system="Summarize the note in three short sentences.",
        messages=[{"role": "user", "content": text}],
    )
    return reply.content[0].text
