import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

LOCAL = "postgresql://postgres:postgres@localhost:5432/stockisticated"
FOLDERS = Path(__file__).parents
# The top of the repository. The server's own container has fewer folders above it.
ENV_FILE = FOLDERS[min(3, len(FOLDERS) - 1)] / ".env"


def setting(name, file=ENV_FILE):
    """From the environment, or else from the .env file."""
    lines = file.read_text("utf-8-sig").splitlines() if file.is_file() else []
    for line in lines:
        found, _, value = line.partition("=")
        if found.strip() == name:
            return os.environ.get(name) or value.strip().strip("\"'")
    return os.environ.get(name)


URL = setting("DATABASE_URL") or LOCAL
MIGRATIONS = Path(__file__).parent.parent / "migrations"

pool = ConnectionPool(URL, open=False, max_size=5, kwargs={"row_factory": dict_row})


def migrate():
    with psycopg.connect(URL) as conn:
        conn.execute("select pg_advisory_xact_lock(7461)")
        conn.execute("create table if not exists migrations (name text primary key)")
        conn.execute("alter table migrations enable row level security")
        done = {name for (name,) in conn.execute("select name from migrations")}
        for file in sorted(MIGRATIONS.glob("*.sql")):
            if file.name not in done:
                conn.execute(file.read_text())
                conn.execute("insert into migrations values (%s)", (file.name,))
