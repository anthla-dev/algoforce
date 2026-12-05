"""Compile once, run every case, classify, compare, stream results."""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import shutil
import signal
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from . import config
from .checkers import check
from .diff import diff_window
from .languages import CLEAN_PATH, Language, RunContext
from .sandbox import ExecResult, Limits, execute, prepare_dir

MB = 1024 * 1024
CACHE_DIR = config.WORK_DIR / "cache"
RUNS_DIR = config.WORK_DIR / "runs"

# Verdicts, in the vocabulary Codeforces uses (all of them are local results).
AC, WA, TLE, MLE, OLE, RE, CE = "AC", "WA", "TLE", "MLE", "OLE", "RE", "CE"
RAN = "RAN"      # ran fine, but the case has no expected output to compare against
IE = "IE"        # the runner itself failed
SKIP = "SKIP"    # cancelled before it ran

SIGNAL_HINTS = {
    signal.SIGSEGV: "segmentation fault: out-of-bounds access, null pointer, or stack overflow",
    signal.SIGFPE: "arithmetic error, e.g. integer division by zero",
    signal.SIGABRT: "aborted: failed assert, uncaught exception, or library check",
    signal.SIGBUS: "bus error: invalid memory access",
    signal.SIGILL: "illegal instruction (e.g. reaching the end of a non-void function)",
}

OOM_MARKERS = (
    ("std::bad_alloc", "std::bad_alloc thrown"),
    ("MemoryError", "Python MemoryError"),
    ("java.lang.OutOfMemoryError", "Java OutOfMemoryError"),
    ("allocation-size-too-big", "allocation too large"),
    ("requested allocation size", "allocation too large"),
)


@dataclass
class CaseSpec:
    id: str
    input: str
    expected: str | None


@dataclass
class RunSpec:
    language: Language
    source: str
    cases: list[CaseSpec]
    time_limit_ms: int
    memory_limit_mb: int
    checker: str
    eps: float


@dataclass
class CompileResult:
    ok: bool
    cached: bool
    build_dir: Path | None
    source_name: str
    output: str
    time_ms: int
    diagnostics: list[dict] = field(default_factory=list)
    reason: str | None = None


# ---------------------------------------------------------------- diagnostics

_DIAG = re.compile(
    r"^(?:.*/)?(?P<file>[\w$.-]+\.(?:cpp|py|java)):(?P<line>\d+):(?:(?P<col>\d+):)?\s*"
    r"(?P<sev>fatal error|error|warning|runtime error)\s*:\s*(?P<msg>.*)$"
)
_SAN_FRAME = re.compile(r"#\d+ 0x[0-9a-f]+ in \S+ \S*main\.cpp:(?P<line>\d+)(?::(?P<col>\d+))?")
_PY_FRAME = re.compile(r'File "[^"]*main\.py", line (?P<line>\d+)')
_JAVA_FRAME = re.compile(r"\((?P<file>[\w$]+\.java):(?P<line>\d+)\)")


def _diag(line: int, col: int | None, severity: str, message: str) -> dict:
    return {"line": line, "column": col or 1, "severity": severity, "message": message.strip()[:500]}


def compile_diagnostics(output: str, source_name: str) -> list[dict]:
    out = []
    for raw in output.splitlines():
        m = _DIAG.match(raw.strip())
        if m and m.group("file") == source_name:
            sev = "warning" if m.group("sev") == "warning" else "error"
            out.append(_diag(int(m.group("line")), int(m.group("col") or 1), sev, m.group("msg")))
    return out[:200]


def runtime_diagnostics(lang: Language, stderr: str, source_name: str) -> list[dict]:
    """Best-effort line number for a crash, from sanitizer/traceback/stack-trace text."""
    lines = stderr.splitlines()
    if lang.monaco == "cpp":
        for raw in lines:
            m = _DIAG.match(raw.strip())
            if m and m.group("sev") == "runtime error":
                return [_diag(int(m.group("line")), int(m.group("col") or 1), "error", m.group("msg"))]
        headline = next((x for x in lines if "ERROR: AddressSanitizer" in x or x.startswith("Error:")), "")
        for raw in lines:
            m = _SAN_FRAME.search(raw)
            if m:
                return [_diag(int(m.group("line")), int(m.group("col") or 1), "error",
                              headline.split("ERROR: ")[-1] or "crash")]
    elif lang.monaco == "python":
        frames = [m for raw in lines if (m := _PY_FRAME.search(raw))]
        if frames:
            last = next((x for x in reversed(lines) if x.strip()), "")
            return [_diag(int(frames[-1].group("line")), 1, "error", last)]
    elif lang.monaco == "java":
        for raw in lines:
            m = _JAVA_FRAME.search(raw)
            if m and m.group("file") == source_name:
                head = next((x for x in lines if x.strip()), "")
                return [_diag(int(m.group("line")), 1, "error", head)]
    return []


# ------------------------------------------------------------------- compiling

_cache_locks: dict[str, threading.Lock] = {}
_cache_locks_guard = threading.Lock()


def _lock_for(key: str) -> threading.Lock:
    with _cache_locks_guard:
        return _cache_locks.setdefault(key, threading.Lock())


def _evict_cache() -> None:
    try:
        entries = sorted((p for p in CACHE_DIR.iterdir() if p.is_dir()), key=lambda p: p.stat().st_mtime)
    except FileNotFoundError:
        return
    for p in entries[: max(0, len(entries) - config.COMPILE_CACHE_ENTRIES)]:
        shutil.rmtree(p, ignore_errors=True)


def _base_env(home: Path, lang: Language) -> dict[str, str]:
    return {"PATH": CLEAN_PATH, "HOME": str(home), "TMPDIR": str(home), "LANG": "C.UTF-8", **lang.env}


def compile_source(lang: Language, source: str, cancel: threading.Event | None = None) -> CompileResult:
    source_name = lang.source_name(source)
    key = hashlib.sha256(
        "\0".join([lang.id, lang.version, lang.compile_display or "", source]).encode()
    ).hexdigest()[:32]
    build = CACHE_DIR / key
    with _lock_for(key):
        if (build / ".ok").exists():
            os.utime(build)
            log = (build / ".log").read_text(errors="replace") if (build / ".log").exists() else ""
            return CompileResult(True, True, build, source_name, log, 0,
                                 compile_diagnostics(log, source_name))
        shutil.rmtree(build, ignore_errors=True)
        prepare_dir(CACHE_DIR)
        prepare_dir(build)
        src = build / source_name
        src.write_text(source)
        os.chmod(src, 0o644)

        if lang.compile_argv is None:
            (build / ".ok").touch()
            _evict_cache()
            return CompileResult(True, False, build, source_name, "", 0)

        limits = Limits(cpu_seconds=config.COMPILE_CPU_SECONDS, wall_seconds=config.COMPILE_WALL_SECONDS,
                        address_space_bytes=None, stack_bytes=None, output_bytes=512 * MB,
                        rss_kill_bytes=4096 * MB, max_processes=None)
        log_path = build / ".log"
        with open(log_path, "w+b") as log:
            res = execute(lang.compile_argv(source_name), cwd=build, stdin=None, stdout=log, stderr=log,
                          limits=limits, env=_base_env(build, lang), cancel=cancel)
            log.seek(0)
            output = log.read(256 * 1024).decode("utf-8", "replace")
        ms = round(res.wall_seconds * 1000)
        diags = compile_diagnostics(output, source_name)
        if res.internal_error:
            return CompileResult(False, False, None, source_name, output, ms, diags, res.internal_error)
        if res.cancelled:
            return CompileResult(False, False, None, source_name, output, ms, diags, "cancelled")
        if res.killed_wall or res.killed_cpu:
            return CompileResult(False, False, None, source_name, output, ms, diags, "compiler timed out")
        if res.crashed:
            why = f"compiler exited with code {res.exit_code}" if res.signal is None \
                else f"compiler killed by {signal.Signals(res.signal).name}"
            shutil.rmtree(build, ignore_errors=True)
            return CompileResult(False, False, None, source_name, output, ms, diags, why)
        (build / ".ok").touch()
        _evict_cache()
        return CompileResult(True, False, build, source_name, output, ms, diags)


# --------------------------------------------------------------------- running

def _signal_name(sig: int) -> str:
    try:
        return signal.Signals(sig).name
    except ValueError:
        return f"signal {sig}"


def classify(res: ExecResult, spec: RunSpec, stderr: str, stdout_len: int) -> tuple[str | None, str]:
    """Return (verdict, reason), or (None, "") when the output should be checked."""
    lang = spec.language
    tl_ms = spec.time_limit_ms
    ml_kb = spec.memory_limit_mb * 1024
    if res.internal_error:
        return IE, res.internal_error
    if res.cancelled:
        return SKIP, "cancelled"
    cpu_ms = round(res.cpu_seconds * 1000)
    limit_s = _effective_tl(spec)
    if res.killed_cpu or res.cpu_seconds > limit_s:
        return TLE, f"CPU time {cpu_ms} ms exceeds {round(limit_s * 1000)} ms" + (
            " (killed)" if res.killed_cpu else "")
    if res.killed_wall:
        return TLE, (f"wall-clock limit hit after {cpu_ms} ms of CPU: the program may be waiting "
                     "for more input or sleeping")
    oom = next((label for marker, label in OOM_MARKERS if marker in stderr), None)
    if not lang.debug:
        if res.killed_rss or res.max_rss_kb > ml_kb:
            return MLE, f"peak memory {res.max_rss_kb / 1024:.1f} MB exceeds {spec.memory_limit_mb} MB"
        if res.crashed and oom:
            return MLE, f"{oom} (allocation failed at the memory limit)"
        if res.crashed and lang.limit_address_space and res.max_rss_kb >= 0.95 * ml_kb:
            return MLE, (f"crashed at {res.max_rss_kb / 1024:.1f} MB, within 5% of the "
                         f"{spec.memory_limit_mb} MB limit (likely an allocation failure)")
    elif res.crashed and oom:
        return MLE, oom
    if res.signal == signal.SIGXFSZ or stdout_len >= config.OUTPUT_LIMIT_BYTES:
        return OLE, f"output exceeded {config.OUTPUT_LIMIT_BYTES // MB} MB"
    if res.crashed:
        if res.signal is not None:
            hint = SIGNAL_HINTS.get(res.signal)
            return RE, f"killed by {_signal_name(res.signal)}" + (f" ({hint})" if hint else "")
        last = next((x.strip() for x in reversed(stderr.splitlines()) if x.strip()), "")
        if "StackOverflowError" in stderr:
            last = "java.lang.StackOverflowError (recursion too deep)"
        return RE, f"exit code {res.exit_code}" + (f": {last[:200]}" if last else "")
    return None, ""


def _effective_tl(spec: RunSpec) -> float:
    tl = spec.time_limit_ms / 1000
    # Sanitizer builds run several times slower; only catch runaway loops.
    return tl * 3 + 1 if spec.language.debug else tl


def _case_limits(spec: RunSpec) -> Limits:
    lang = spec.language
    ml = spec.memory_limit_mb * MB
    tl = _effective_tl(spec)
    vm = not lang.limit_address_space
    if lang.debug:
        rss_kill = max(2048 * MB, 4 * ml)
    elif vm:
        rss_kill = int(ml * 1.25) + 32 * MB
    else:
        rss_kill = None
    return Limits(
        cpu_seconds=tl,
        wall_seconds=tl * 2 + 1 + (2 if vm else 0),
        address_space_bytes=ml + config.ADDRESS_SPACE_SLACK_BYTES if lang.limit_address_space else None,
        stack_bytes=ml,  # Codeforces gives a 256 MiB stack; match the memory limit
        output_bytes=config.OUTPUT_LIMIT_BYTES,
        rss_kill_bytes=rss_kill,
        max_processes=lang.max_processes,
    )


def _tail(text: str, n: int) -> tuple[str, bool]:
    return (text, False) if len(text) <= n else ("…" + text[-n:], True)


def run_case(spec: RunSpec, comp: CompileResult, case: CaseSpec, run_dir: Path,
             cancel: threading.Event) -> dict:
    case_dir = run_dir / uuid.uuid4().hex[:12]
    prepare_dir(case_dir)
    try:
        text = case.input.replace("\r\n", "\n")
        if text and not text.endswith("\n"):
            text += "\n"
        in_path = case_dir / "input.txt"
        in_path.write_text(text)
        with open(in_path, "rb") as fin, open(case_dir / "stdout.txt", "w+b") as fout, \
                open(case_dir / "stderr.txt", "w+b") as ferr:
            ctx = RunContext(comp.build_dir, comp.source_name, spec.memory_limit_mb)
            res = execute(spec.language.run_argv(ctx), cwd=case_dir, stdin=fin, stdout=fout, stderr=ferr,
                          limits=_case_limits(spec), env=_base_env(case_dir, spec.language), cancel=cancel)
            # Read back through the descriptors we opened; never re-resolve paths the
            # program could have replaced (e.g. with a symlink).
            fout.seek(0)
            out_bytes = fout.read(config.OUTPUT_LIMIT_BYTES + 1)
            ferr.seek(0, os.SEEK_END)
            size = ferr.tell()
            ferr.seek(max(0, size - 256 * 1024))
            err_text = ferr.read().decode("utf-8", "replace")
    finally:
        shutil.rmtree(case_dir, ignore_errors=True)

    out_text = out_bytes.decode("utf-8", "replace")
    verdict, reason = classify(res, spec, err_text, len(out_bytes))
    check_msg = None
    diff = None
    if verdict is None:
        if case.expected is None:
            verdict, reason = RAN, "no expected output to compare against"
        else:
            cr = check(spec.checker, case.expected, out_text, spec.eps)
            verdict = AC if cr.ok else WA
            check_msg = cr.message
            if not cr.ok:
                diff = diff_window(case.expected, out_text, cr.expected_line, cr.actual_line)

    stdout_shown = out_text[: config.DISPLAY_STDOUT_BYTES]
    stderr_shown, stderr_cut = _tail(err_text, config.DISPLAY_STDERR_BYTES)
    diags = runtime_diagnostics(spec.language, err_text, comp.source_name) if res.crashed else []
    return {
        "id": case.id,
        "verdict": verdict,
        "reason": reason,
        "checker": check_msg,
        "time_ms": round(res.cpu_seconds * 1000),
        "wall_ms": round(res.wall_seconds * 1000),
        "memory_kb": res.max_rss_kb,
        "exit_code": res.exit_code,
        "signal": _signal_name(res.signal) if res.signal is not None else None,
        "stdout": stdout_shown,
        "stdout_bytes": len(out_bytes),
        "stdout_truncated": len(out_text) > len(stdout_shown),
        "stderr": stderr_shown,
        "stderr_truncated": stderr_cut,
        "diff": diff,
        "diagnostics": diags,
    }


# ---------------------------------------------------------------- run registry

class Run:
    def __init__(self) -> None:
        self.id = uuid.uuid4().hex[:16]
        self.events: list[dict] = []
        self.cond = asyncio.Condition()
        self.cancel = threading.Event()
        self.finished = False
        self.created = time.time()

    async def emit(self, event: dict, final: bool = False) -> None:
        async with self.cond:
            self.events.append(event)
            if final:
                self.finished = True
            self.cond.notify_all()

    async def stream(self):
        i = 0
        while True:
            async with self.cond:
                await self.cond.wait_for(lambda: len(self.events) > i or self.finished)
                batch = self.events[i:]
                i = len(self.events)
                done = self.finished
            for ev in batch:
                yield ev
            if done and i == len(self.events):
                return


RUNS: dict[str, Run] = {}
_case_sem: asyncio.Semaphore | None = None
_case_sem_loop: asyncio.AbstractEventLoop | None = None


def new_run() -> Run:
    for rid in sorted(RUNS, key=lambda r: RUNS[r].created)[:-30]:
        if RUNS[rid].finished:
            del RUNS[rid]
    run = Run()
    RUNS[run.id] = run
    return run


ORDER = [CE, IE, RE, MLE, TLE, OLE, WA]


async def execute_run(run: Run, spec: RunSpec) -> None:
    global _case_sem, _case_sem_loop
    loop = asyncio.get_running_loop()
    if _case_sem is None or _case_sem_loop is not loop:
        _case_sem, _case_sem_loop = asyncio.Semaphore(config.PARALLEL_CASES), loop
    run_dir = RUNS_DIR / run.id
    try:
        await run.emit({"type": "compiling", "language": spec.language.id})
        comp = await asyncio.to_thread(compile_source, spec.language, spec.source, run.cancel)
        await run.emit({"type": "compile", "ok": comp.ok, "cached": comp.cached, "time_ms": comp.time_ms,
                        "output": comp.output, "reason": comp.reason, "diagnostics": comp.diagnostics})
        if not comp.ok:
            await run.emit({"type": "done", "verdict": CE, "passed": 0, "total": len(spec.cases),
                            "max_time_ms": 0, "max_memory_kb": 0, "first_failed": None}, final=True)
            return
        prepare_dir(RUNS_DIR)
        prepare_dir(run_dir)
        results: dict[str, dict] = {}

        async def one(case: CaseSpec) -> None:
            async with _case_sem:
                if run.cancel.is_set():
                    r = {"id": case.id, "verdict": SKIP, "reason": "cancelled"}
                else:
                    await run.emit({"type": "case_start", "id": case.id})
                    r = await asyncio.to_thread(run_case, spec, comp, case, run_dir, run.cancel)
            results[case.id] = r
            await run.emit({"type": "case", "result": r})

        await asyncio.gather(*(one(c) for c in spec.cases))

        ordered = [results[c.id] for c in spec.cases]
        failed = next((r for r in ordered if r["verdict"] not in (AC, RAN, SKIP)), None)
        if failed:
            overall = failed["verdict"]
        elif any(r["verdict"] == SKIP for r in ordered):
            overall = SKIP
        elif any(r["verdict"] == RAN for r in ordered):
            overall = RAN
        else:
            overall = AC
        await run.emit({
            "type": "done",
            "verdict": overall,
            "passed": sum(r["verdict"] == AC for r in ordered),
            "total": len(ordered),
            "max_time_ms": max((r.get("time_ms", 0) for r in ordered), default=0),
            "max_memory_kb": max((r.get("memory_kb", 0) for r in ordered), default=0),
            "first_failed": failed["id"] if failed else None,
        }, final=True)
    except Exception as e:  # surface runner bugs instead of hanging the stream
        await run.emit({"type": "error", "message": f"{type(e).__name__}: {e}"}, final=True)
        raise
    finally:
        shutil.rmtree(run_dir, ignore_errors=True)
