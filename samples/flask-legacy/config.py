"""Settings, read from the environment; a .env file is loaded first."""
import os

from dotenv import load_dotenv

load_dotenv()

SECRET_KEY = os.environ.get("SECRET_KEY", "dev")
DATABASE = os.getenv("BLOG_DATABASE", "blog.sqlite3")
POSTS_PER_PAGE = int(os.environ.get("POSTS_PER_PAGE", "10"))
DEBUG = os.environ.get("FLASK_DEBUG") == "1"
