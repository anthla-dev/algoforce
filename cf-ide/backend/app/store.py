"""SQLite persistence for problems, their test cases, and settings."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from typing import Any

from . import config

_lock = threading.Lock()
_conn: sqlite3.Connection | None = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS problems (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL DEFAULT 'Untitled',
    url             TEXT,
    grp             TEXT,
    time_limit_ms   INTEGER NOT NULL DEFAULT 2000,
    memory_limit_mb INTEGER NOT NULL DEFAULT 256,
    checker         TEXT NOT NULL DEFAULT 'tokens',
    eps             REAL NOT NULL DEFAULT 1e-6,
    language        TEXT,
    source          TEXT NOT NULL DEFAULT '',
    interactive     INTEGER NOT NULL DEFAULT 0,
    created_at      REAL NOT NULL,
    updated_at      REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS problems_url ON problems(url);
CREATE TABLE IF NOT EXISTS tests (
    problem_id INTEGER NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
    cid        TEXT NOT NULL,
    ordinal    INTEGER NOT NULL,
    input      TEXT NOT NULL DEFAULT '',
    expected   TEXT,
    PRIMARY KEY (problem_id, cid)
);
CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

PROBLEM_FIELDS = ("name", "url", "grp", "time_limit_ms", "memory_limit_mb", "checker", "eps",
                  "language", "source", "interactive")


def conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        _conn = sqlite3.connect(config.DB_PATH, check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.execute("PRAGMA foreign_keys = ON")
        _conn.execute("PRAGMA journal_mode = WAL")
        _conn.executescript(SCHEMA)
    return _conn


def _problem_row(row: sqlite3.Row, tests: list[sqlite3.Row]) -> dict:
    d = {k: row[k] for k in row.keys()}
    d["interactive"] = bool(d["interactive"])
    d["tests"] = [{"id": t["cid"], "input": t["input"], "expected": t["expected"]} for t in tests]
    return d


def list_problems() -> list[dict]:
    with _lock:
        rows = conn().execute(
            "SELECT p.id, p.name, p.url, p.grp, p.updated_at, COUNT(t.cid) AS tests "
            "FROM problems p LEFT JOIN tests t ON t.problem_id = p.id "
            "GROUP BY p.id ORDER BY p.updated_at DESC").fetchall()
    return [dict(r) for r in rows]


def get_problem(pid: int) -> dict | None:
    with _lock:
        c = conn()
        row = c.execute("SELECT * FROM problems WHERE id = ?", (pid,)).fetchone()
        if row is None:
            return None
        tests = c.execute("SELECT * FROM tests WHERE problem_id = ? ORDER BY ordinal", (pid,)).fetchall()
    return _problem_row(row, tests)


def find_by_url(url: str) -> int | None:
    with _lock:
        row = conn().execute("SELECT id FROM problems WHERE url = ? ORDER BY id DESC LIMIT 1",
                             (url,)).fetchone()
    return row["id"] if row else None


def _write_tests(c: sqlite3.Connection, pid: int, tests: list[dict]) -> None:
    c.execute("DELETE FROM tests WHERE problem_id = ?", (pid,))
    c.executemany(
        "INSERT INTO tests (problem_id, cid, ordinal, input, expected) VALUES (?, ?, ?, ?, ?)",
        [(pid, t.get("id") or uuid.uuid4().hex[:12], i, t.get("input", ""), t.get("expected"))
         for i, t in enumerate(tests)])


def create_problem(data: dict[str, Any]) -> dict:
    now = time.time()
    fields = {k: data[k] for k in PROBLEM_FIELDS if k in data and data[k] is not None}
    with _lock:
        c = conn()
        cols = ", ".join([*fields, "created_at", "updated_at"])
        marks = ", ".join("?" * (len(fields) + 2))
        cur = c.execute(f"INSERT INTO problems ({cols}) VALUES ({marks})", (*fields.values(), now, now))
        pid = cur.lastrowid
        _write_tests(c, pid, data.get("tests", []))
        c.commit()
    return get_problem(pid)


def update_problem(pid: int, data: dict[str, Any]) -> dict | None:
    fields = {k: data[k] for k in PROBLEM_FIELDS if k in data}
    with _lock:
        c = conn()
        if c.execute("SELECT 1 FROM problems WHERE id = ?", (pid,)).fetchone() is None:
            return None
        if fields:
            sets = ", ".join(f"{k} = ?" for k in fields)
            c.execute(f"UPDATE problems SET {sets}, updated_at = ? WHERE id = ?",
                      (*fields.values(), time.time(), pid))
        if "tests" in data:
            _write_tests(c, pid, data["tests"])
            c.execute("UPDATE problems SET updated_at = ? WHERE id = ?", (time.time(), pid))
        c.commit()
    return get_problem(pid)


def delete_problem(pid: int) -> bool:
    with _lock:
        c = conn()
        cur = c.execute("DELETE FROM problems WHERE id = ?", (pid,))
        c.commit()
    return cur.rowcount > 0


def get_settings() -> dict:
    with _lock:
        rows = conn().execute("SELECT key, value FROM settings").fetchall()
    return {r["key"]: json.loads(r["value"]) for r in rows}


def put_settings(values: dict) -> dict:
    with _lock:
        c = conn()
        c.executemany("INSERT INTO settings (key, value) VALUES (?, ?) "
                      "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                      [(k, json.dumps(v)) for k, v in values.items()])
        c.commit()
    return get_settings()
