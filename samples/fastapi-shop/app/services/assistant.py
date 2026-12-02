import os

import anthropic


def suggest_description(product_name: str, keywords: list[str]) -> str:
    """A two-sentence catalogue description of a product, written by Claude."""
    client = anthropic.Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])
    prompt = f"Write a two-sentence description for the shop product '{product_name}'."
    if keywords:
        prompt += " Mention: " + ", ".join(keywords) + "."
    message = client.messages.create(
        model="claude-sonnet-4-5",
        max_tokens=1024,
        messages=[{"role": "user", "content": prompt}],
    )
    return "".join(block.text for block in message.content if block.type == "text").strip()
