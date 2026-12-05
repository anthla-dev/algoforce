"""HTTP API, event streams, Competitive Companion import, and static frontend."""

from __future__ import annotations

import asyncio
import json
import os
import uuid
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config, store
from .checkers import MODES
from .judge import RUNS, CaseSpec, RunSpec, execute_run, new_run
from .languages import TEMPLATES, detect_languages

app = FastAPI(title="CF IDE", docs_url="/api/docs", openapi_url="/api/openapi.json")
LANGUAGES = detect_languages()
_tasks: set[asyncio.Task] = set()

ALLOWED_HOSTS = {"localhost", "127.0.0.1", "::1", *filter(None, os.environ.get(
    "CFIDE_ALLOWED_HOSTS", "").split(","))}

Checker = Literal["tokens", "tokens_ci", "float", "lines", "exact"]
assert set(Checker.__args__) == set(MODES)


# ------------------------------------------------------------------ security
# The server executes code, so it must not be drivable by other websites open in
# the same browser: reject unknown Host headers (DNS rebinding) and require a
# custom header on state-changing API calls (forces a CORS preflight, which fails).

@app.middleware("http")
async def guard(request: Request, call_next):
    host = request.headers.get("host", "")
    hostname = host.rsplit(":", 1)[0] if not host.startswith("[") else host[1:host.find("]")]
    if hostname not in ALLOWED_HOSTS:
        return JSONResponse({"detail": f"host '{hostname}' not allowed"}, status_code=403)
    path = request.url.path
    if path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
        if request.headers.get("x-cfide") != "1":
            return JSONResponse({"detail": "missing X-CFIDE header"}, status_code=403)
    origin = request.headers.get("origin")
    if origin and path.startswith("/api/"):
        if origin.split("://", 1)[-1] != host:
            return JSONResponse({"detail": "cross-origin request rejected"}, status_code=403)
    return await call_next(request)


# -------------------------------------------------------------------- models

class TestIn(BaseModel):
    id: str | None = None
    input: str = ""
    expected: str | None = None


class ProblemIn(BaseModel):
    name: str | None = None
    url: str | None = None
    grp: str | None = None
    time_limit_ms: int | None = Field(None, ge=100, le=30_000)
    memory_limit_mb: int | None = Field(None, ge=16, le=4096)
    checker: Checker | None = None
    eps: float | None = Field(None, gt=0, lt=1)
    language: str | None = None
    source: str | None = None
    interactive: bool | None = None
    tests: list[TestIn] | None = None


class RunIn(BaseModel):
    language: str
    source: str = Field(max_length=1_000_000)
    tests: list[TestIn]
    time_limit_ms: int = Field(2000, ge=100, le=30_000)
    memory_limit_mb: int = Field(256, ge=16, le=4096)
    checker: Checker = "tokens"
    eps: float = Field(1e-6, gt=0, lt=1)


# --------------------------------------------------------------- event hub

class Hub:
    def __init__(self) -> None:
        self.subscribers: set[asyncio.Queue] = set()

    def publish(self, event: dict) -> None:
        for q in self.subscribers:
            q.put_nowait(event)


hub = Hub()


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data)}\n\n"


SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


# ---------------------------------------------------------------- endpoints

@app.get("/api/health")
def health():
    return {"ok": True, "languages": list(LANGUAGES)}


@app.get("/api/languages")
def languages():
    return [lang.public() for lang in LANGUAGES.values()]


def _default_language() -> str | None:
    pref = store.get_settings().get("default_language")
    if pref in LANGUAGES:
        return pref
    return next((lid for lid in ("cpp23", "cpp20", "python3") if lid in LANGUAGES), None)


def _template(lang_id: str | None) -> str:
    if lang_id is None or lang_id not in LANGUAGES:
        return ""
    custom = store.get_settings().get(f"template:{lang_id}")
    return custom if isinstance(custom, str) else TEMPLATES.get(LANGUAGES[lang_id].monaco, "")


@app.get("/api/problems")
def list_problems():
    return store.list_problems()


@app.post("/api/problems")
def create_problem(body: ProblemIn):
    data = body.model_dump(exclude_none=True)
    data["tests"] = [t.model_dump() for t in body.tests or []]
    data.setdefault("language", _default_language())
    data.setdefault("source", _template(data["language"]))
    if not data["tests"]:
        data["tests"] = [{"id": uuid.uuid4().hex[:12], "input": "", "expected": ""}]
    return store.create_problem(data)


@app.get("/api/problems/{pid}")
def get_problem(pid: int):
    p = store.get_problem(pid)
    if p is None:
        raise HTTPException(404, "problem not found")
    return p


@app.put("/api/problems/{pid}")
def update_problem(pid: int, body: ProblemIn):
    data = body.model_dump(exclude_unset=True)
    if body.tests is not None:
        data["tests"] = [t.model_dump() for t in body.tests]
    p = store.update_problem(pid, data)
    if p is None:
        raise HTTPException(404, "problem not found")
    return p


@app.delete("/api/problems/{pid}")
def delete_problem(pid: int):
    if not store.delete_problem(pid):
        raise HTTPException(404, "problem not found")
    return {"ok": True}


@app.get("/api/settings")
def get_settings():
    return store.get_settings()


@app.put("/api/settings")
def put_settings(values: dict):
    return store.put_settings(values)


@app.post("/api/runs")
async def start_run(body: RunIn):
    lang = LANGUAGES.get(body.language)
    if lang is None:
        raise HTTPException(400, f"unknown language '{body.language}'")
    if not body.tests:
        raise HTTPException(400, "no test cases")
    if len(body.tests) > config.MAX_CASES_PER_RUN:
        raise HTTPException(400, f"at most {config.MAX_CASES_PER_RUN} cases per run")
    for t in body.tests:
        if len(t.input.encode()) > config.MAX_INPUT_BYTES:
            raise HTTPException(400, f"case input larger than {config.MAX_INPUT_BYTES // 2**20} MB")
    spec = RunSpec(
        language=lang, source=body.source,
        cases=[CaseSpec(t.id or uuid.uuid4().hex[:12], t.input,
                        t.expected if (t.expected or "").strip() else None) for t in body.tests],
        time_limit_ms=body.time_limit_ms, memory_limit_mb=body.memory_limit_mb,
        checker=body.checker, eps=body.eps,
    )
    run = new_run()
    task = asyncio.create_task(execute_run(run, spec))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return {"run_id": run.id}


@app.get("/api/runs/{run_id}/events")
async def run_events(run_id: str):
    run = RUNS.get(run_id)
    if run is None:
        raise HTTPException(404, "run not found")

    async def gen():
        async for ev in run.stream():
            yield _sse(ev)

    return StreamingResponse(gen(), media_type="text/event-stream", headers=SSE_HEADERS)


@app.post("/api/runs/{run_id}/cancel")
def cancel_run(run_id: str):
    run = RUNS.get(run_id)
    if run is None:
        raise HTTPException(404, "run not found")
    run.cancel.set()
    return {"ok": True}


@app.get("/api/events")
async def events(request: Request):
    q: asyncio.Queue = asyncio.Queue()
    hub.subscribers.add(q)

    async def gen():
        try:
            yield ": connected\n\n"
            while not await request.is_disconnected():
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=15)
                    yield _sse(ev)
                except asyncio.TimeoutError:
                    yield ": ping\n\n"
        finally:
            hub.subscribers.discard(q)

    return StreamingResponse(gen(), media_type="text/event-stream", headers=SSE_HEADERS)


# --------------------------------------------------- Competitive Companion
# The extension POSTs JSON to "/" on a local port: name, group, url, interactive,
# memoryLimit (MB), timeLimit (ms), tests [{input, output}], ...

@app.post("/")
async def companion_import(request: Request):
    origin = request.headers.get("origin", "")
    if origin and not origin.startswith(("chrome-extension://", "moz-extension://", "safari-web-extension://")):
        raise HTTPException(403, "imports are accepted from the browser extension only")
    try:
        data = await request.json()
    except ValueError:
        raise HTTPException(400, "expected JSON")
    tests = [{"id": uuid.uuid4().hex[:12], "input": t.get("input", ""), "expected": t.get("output", "")}
             for t in data.get("tests", []) if isinstance(t, dict)]
    fields = {
        "name": data.get("name") or "Imported problem",
        "url": data.get("url"),
        "grp": data.get("group"),
        "time_limit_ms": max(100, min(30_000, int(data.get("timeLimit") or 2000))),
        "memory_limit_mb": max(16, min(4096, int(data.get("memoryLimit") or 256))),
        "interactive": bool(data.get("interactive")),
        "tests": tests,
    }
    existing = store.find_by_url(fields["url"]) if fields["url"] else None
    if existing is not None:
        problem = store.update_problem(existing, fields)  # keep the source you already wrote
    else:
        lang = _default_language()
        problem = store.create_problem({**fields, "language": lang, "source": _template(lang)})
    hub.publish({"type": "problem_imported", "id": problem["id"], "name": problem["name"],
                 "updated": existing is not None})
    return {"ok": True, "id": problem["id"]}


# ------------------------------------------------------------ static frontend

if config.FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=config.FRONTEND_DIST, html=True), name="frontend")
