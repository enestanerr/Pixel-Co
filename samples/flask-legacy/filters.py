from datetime import datetime

from markupsafe import Markup, escape


def datetimeformat(value, fmt="%d %b %Y"):
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    return value.strftime(fmt)


def excerpt(text, length=160):
    if len(text) > length:
        text = text[:length].rsplit(" ", 1)[0] + "..."
    return Markup("<p>%s</p>") % escape(text)
