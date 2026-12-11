"""Dual SQLite/PostgreSQL database compatibility layer for RIDE LINK.

Local development keeps SQLite. Set DATABASE_URL (or RIDE_LINK_DATABASE_URL)
to a PostgreSQL URL on Render to use Neon.
"""
from __future__ import annotations

import os
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

DATABASE_URL = (os.getenv("DATABASE_URL") or os.getenv("RIDE_LINK_DATABASE_URL") or "").strip()
USE_POSTGRES = DATABASE_URL.startswith(("postgres://", "postgresql://"))


class CursorAdapter:
    def __init__(self, cursor: Any, lastrowid: int | None = None):
        self._cursor = cursor
        self.lastrowid = lastrowid

    def fetchone(self):
        return self._cursor.fetchone()

    def fetchall(self):
        return self._cursor.fetchall()


class PostgresConnection:
    def __init__(self, connection: Any):
        self._connection = connection

    @property
    def row_factory(self):
        # Compatibility with the existing SQLite initialization code.
        return None

    @row_factory.setter
    def row_factory(self, value):
        pass

    def execute(self, sql: str, params=()):
        from psycopg import errors

        statement = sql.strip()
        ignored_insert = bool(re.match(r"INSERT\s+OR\s+IGNORE\s+INTO\s+", statement, re.I))
        if ignored_insert:
            statement = re.sub(r"INSERT\s+OR\s+IGNORE\s+INTO\s+", "INSERT INTO ", statement, count=1, flags=re.I)
            statement = statement.rstrip().rstrip(";") + " ON CONFLICT DO NOTHING"

        # Existing application SQL uses SQLite's qmark placeholders.
        statement = statement.replace("?", "%s")

        # Emulate sqlite cursor.lastrowid for tables with generated integer IDs.
        match = re.match(r"INSERT\s+INTO\s+([a-zA-Z_][\w]*)", statement, re.I)
        needs_id = bool(match and not ignored_insert and match.group(1).lower() not in {"active_room_sessions", "club_profile"})
        if needs_id and not re.search(r"\bRETURNING\b", statement, re.I):
            statement = statement.rstrip().rstrip(";") + " RETURNING id"
        try:
            cursor = self._connection.execute(statement, params)
        except errors.UniqueViolation as exc:
            raise sqlite3.IntegrityError(str(exc)) from exc
        lastrowid = None
        if needs_id:
            row = cursor.fetchone()
            if row:
                lastrowid = row["id"]
        return CursorAdapter(cursor, lastrowid)

    def executescript(self, script: str):
        for statement in script.split(";"):
            if statement.strip():
                self.execute(statement)

    def table_columns(self, table_name: str) -> set[str]:
        rows = self.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = ?",
            (table_name,),
        ).fetchall()
        return {row["column_name"] for row in rows}

    def commit(self):
        self._connection.commit()

    def rollback(self):
        self._connection.rollback()

    def close(self):
        self._connection.close()


@contextmanager
def connect(database_path: Path) -> Iterator[Any]:
    if USE_POSTGRES:
        import psycopg
        from psycopg.rows import dict_row

        connection = PostgresConnection(psycopg.connect(DATABASE_URL, row_factory=dict_row))
    else:
        database_path.parent.mkdir(parents=True, exist_ok=True)
        raw = sqlite3.connect(database_path)
        raw.row_factory = sqlite3.Row
        connection = raw
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def postgres_schema_sql() -> str:
    return """
    CREATE TABLE IF NOT EXISTS touring_themes (
        id BIGSERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        is_active SMALLINT NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS member_sessions (
        id BIGSERIAL PRIMARY KEY,
        member_name TEXT NOT NULL,
        theme_id BIGINT NOT NULL REFERENCES touring_themes(id),
        session_token TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        group_id BIGINT,
        member_number TEXT
    );
    CREATE TABLE IF NOT EXISTS club_profile (
        id BIGINT PRIMARY KEY CHECK (id = 1),
        club_name TEXT NOT NULL DEFAULT 'RIDE LINK CLUB',
        logo_path TEXT,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS touring_groups (
        id BIGSERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        theme_id BIGINT REFERENCES touring_themes(id),
        is_active SMALLINT NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS group_members (
        id BIGSERIAL PRIMARY KEY,
        group_id BIGINT NOT NULL REFERENCES touring_groups(id),
        member_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        member_number TEXT,
        UNIQUE(group_id, member_name)
    );
    CREATE TABLE IF NOT EXISTS room_memberships (
        id BIGSERIAL PRIMARY KEY,
        group_id BIGINT NOT NULL REFERENCES touring_groups(id),
        member_name TEXT NOT NULL,
        room_type TEXT NOT NULL,
        invited_by TEXT,
        accepted SMALLINT NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS active_room_sessions (
        member_name TEXT PRIMARY KEY,
        group_id BIGINT NOT NULL REFERENCES touring_groups(id),
        room_type TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    ALTER TABLE member_sessions ADD COLUMN IF NOT EXISTS group_id BIGINT;
    ALTER TABLE member_sessions ADD COLUMN IF NOT EXISTS member_number TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_group_member_number
        ON group_members(group_id, member_number) WHERE member_number IS NOT NULL;
    """
