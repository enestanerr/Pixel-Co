"""Create the tables and the first user: python init_db.py <username>"""
import getpass
import sqlite3
import sys

import config
from auth import hash_password


def init_db(username, password):
    conn = sqlite3.connect(config.DATABASE)
    with open("schema.sql", encoding="utf-8") as f:
        conn.executescript(f.read())
    conn.execute(
        "INSERT INTO users (username, password_hash) VALUES (?, ?)",
        (username, hash_password(password)),
    )
    conn.commit()
    conn.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    init_db(sys.argv[1], getpass.getpass("Password: "))
    print("Database ready:", config.DATABASE)
