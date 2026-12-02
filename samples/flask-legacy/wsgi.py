"""Production entry point.

    gunicorn --workers 2 wsgi:application
"""
from app import app

application = app
