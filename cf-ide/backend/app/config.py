"""Runtime configuration, read from environment variables (all optional)."""

from __future__ import annotations

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


# Where the SQLite database lives.
DATA_DIR = Path(os.environ.get("CFIDE_DATA_DIR", BACKEND_DIR / "data"))
DB_PATH = DATA_DIR / "cfide.sqlite3"

# Scratch space for compiled binaries and per-case run directories.
WORK_DIR = Path(os.environ.get("CFIDE_WORK_DIR", "/tmp/cfide"))

# Built frontend (served at / when present).
FRONTEND_DIST = Path(os.environ.get("CFIDE_FRONTEND_DIST", PROJECT_DIR / "frontend" / "dist"))

HOST = os.environ.get("CFIDE_HOST", "127.0.0.1")
PORT = _int("CFIDE_PORT", 8000)

# Port for Competitive Companion. 27121 is one of the extension's built-in ports
# (the one it uses for CPH). Set to 0 to disable the listener.
CC_PORT = _int("CFIDE_CC_PORT", 27121)

# When the server runs as root (e.g. in Docker), user programs and compilers are
# started as this uid/gid instead, so they cannot touch the server's files.
RUNNER_UID = os.environ.get("CFIDE_RUNNER_UID")
RUNNER_GID = os.environ.get("CFIDE_RUNNER_GID", RUNNER_UID)

# How many test cases may execute at the same time. 1 gives the most stable timings.
PARALLEL_CASES = max(1, _int("CFIDE_PARALLEL_CASES", 1))

# Limits that protect the machine rather than model a problem's limits.
OUTPUT_LIMIT_BYTES = _int("CFIDE_OUTPUT_LIMIT_MB", 64) * 1024 * 1024
MAX_INPUT_BYTES = _int("CFIDE_MAX_INPUT_MB", 16) * 1024 * 1024
MAX_CASES_PER_RUN = _int("CFIDE_MAX_CASES", 100)
COMPILE_CPU_SECONDS = _int("CFIDE_COMPILE_CPU_SECONDS", 30)
COMPILE_WALL_SECONDS = _int("CFIDE_COMPILE_WALL_SECONDS", 60)

# How much of a program's stdout/stderr is sent back to the browser.
DISPLAY_STDOUT_BYTES = 64 * 1024
DISPLAY_STDERR_BYTES = 16 * 1024

# Address-space headroom above the problem's memory limit for native programs.
# The verdict still uses peak RSS against the real limit; this only stops runaways.
ADDRESS_SPACE_SLACK_BYTES = 64 * 1024 * 1024

# Extra CPU time a program may use past the time limit before it is killed,
# so a TLE can report how long the program actually ran.
EXTRA_TIME_SECONDS = 0.5

# Compiled-binary cache entries to keep.
COMPILE_CACHE_ENTRIES = _int("CFIDE_CACHE_ENTRIES", 64)
