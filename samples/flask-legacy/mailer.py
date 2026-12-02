import smtplib
from email.message import EmailMessage
from os import environ, getenv

SMTP_HOST = getenv("SMTP_HOST", "localhost")
ADMIN_EMAIL = environ.get("ADMIN_EMAIL", "admin@blog.test")


def send_contact_mail(sender, text):
    msg = EmailMessage()
    msg["Subject"] = "Message from the blog contact form"
    msg["From"] = sender
    msg["To"] = ADMIN_EMAIL
    msg.set_content(text)
    with smtplib.SMTP(SMTP_HOST) as smtp:
        password = environ.get("SMTP_PASSWORD")
        if password:
            smtp.login(environ["SMTP_USER"], password)
        smtp.send_message(msg)
