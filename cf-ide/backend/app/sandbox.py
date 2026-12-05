"""Run one process with resource limits and measure it.

This is the "rlimit" runner:
  * limits are applied with `prlimit` (util-linux): CPU, address space, stack, file size, processes;
  * the program is started by the small `cfide-exec` launcher (cfide_exec.c), which reaps it
    with wait4() and reports CPU time and peak RSS;
  * a watchdog thread enforces wall time, CPU time at ~20 ms resolution, an RSS ceiling,
    and cancellation, by killing the program's process group.

It measures well, but it is NOT a security sandbox: there is no filesystem or network
isolation. It is meant for running your own code. A stricter backend (e.g. IOI isolate
on a Linux VM) can implement the same `execute` signature.
"""

from __future__ import annotations

import math
import os
import shutil
import signal
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

from . import config

PAGE_SIZE = os.sysconf("SC_PAGE_SIZE")
CLK_TCK = os.sysconf("SC_CLK_TCK")
HELPER_SRC = Path(__file__).with_name("cfide_exec.c")


@dataclass
class Limits:
    cpu_seconds: float | None          # verdict threshold; kill happens at + EXTRA_TIME_SECONDS
    wall_seconds: float
    address_space_bytes: int | None    # RLIMIT_AS
    stack_bytes: int | None            # RLIMIT_STACK
    output_bytes: int                  # RLIMIT_FSIZE (per file)
    rss_kill_bytes: int | None         # watchdog kills above this peak RSS
    max_processes: int | None          # RLIMIT_NPROC (only applied with a dedicated runner uid)


@dataclass
class ExecResult:
    exit_code: int | None = None
    signal: int | None = None
    cpu_seconds: float = 0.0
    wall_seconds: float = 0.0
    max_rss_kb: int = 0
    killed_wall: bool = False
    killed_cpu: bool = False
    killed_rss: bool = False
    cancelled: bool = False
    internal_error: str | None = None

    @property
    def crashed(self) -> bool:
        return self.signal is not None or (self.exit_code not in (0, None))


# ------------------------------------------------------------------ helpers

_helper: Path | None = None
_helper_lock = threading.Lock()


def helper_path() -> Path:
    """Build cfide-exec once (needs gcc), cached in WORK_DIR/bin."""
    global _helper
    with _helper_lock:
        if _helper is not None:
            return _helper
        bindir = config.WORK_DIR / "bin"
        bindir.mkdir(parents=True, exist_ok=True)
        os.chmod(config.WORK_DIR, 0o755)
        os.chmod(bindir, 0o755)
        target = bindir / "cfide-exec"
        if not target.exists() or target.stat().st_mtime < HELPER_SRC.stat().st_mtime:
            cc = shutil.which("gcc") or shutil.which("cc")
            argv = [cc, "-O2"] if cc else [shutil.which("g++") or "g++", "-x", "c", "-O2"]
            tmp = bindir / f"cfide-exec.{os.getpid()}.tmp"
            r = subprocess.run([*argv, "-o", str(tmp), str(HELPER_SRC)], capture_output=True, text=True)
            if r.returncode != 0:
                raise RuntimeError(f"could not build cfide-exec (is gcc installed?): {r.stderr.strip()}")
            os.chmod(tmp, 0o755)
            os.replace(tmp, target)
        _helper = target
        return target


def _runner_ids() -> tuple[int, int] | None:
    if os.geteuid() != 0 or not config.RUNNER_UID:
        return None
    return int(config.RUNNER_UID), int(config.RUNNER_GID or config.RUNNER_UID)


def prepare_dir(path: Path) -> None:
    """Create a directory the runner user can write to."""
    path.mkdir(parents=True, exist_ok=True)
    ids = _runner_ids()
    if ids:
        os.chown(path, *ids)
    os.chmod(path, 0o755)


def _prlimit_args(limits: Limits) -> list[str]:
    args = ["prlimit", "--core=0"]
    if limits.cpu_seconds is not None:
        soft = math.ceil(limits.cpu_seconds + config.EXTRA_TIME_SECONDS) + 1
        args.append(f"--cpu={soft}:{soft + 1}")
    if limits.address_space_bytes is not None:
        args.append(f"--as={limits.address_space_bytes}")
    if limits.stack_bytes is not None:
        args.append(f"--stack={limits.stack_bytes}")
    args.append(f"--fsize={limits.output_bytes}")
    if limits.max_processes is not None and _runner_ids():
        args.append(f"--nproc={limits.max_processes}")
    return args + ["--"]


def _proc_cpu_seconds(pid: int) -> float | None:
    try:
        with open(f"/proc/{pid}/stat", "rb") as f:
            data = f.read()
    except OSError:
        return None
    # Fields after the ")" that closes the command name; utime/stime are fields 14/15.
    rest = data[data.rfind(b")") + 2:].split()
    try:
        return (int(rest[11]) + int(rest[12])) / CLK_TCK
    except (IndexError, ValueError):
        return None


def _proc_rss_bytes(pid: int) -> int | None:
    try:
        with open(f"/proc/{pid}/statm", "rb") as f:
            return int(f.read().split()[1]) * PAGE_SIZE
    except (OSError, IndexError, ValueError):
        return None


# ------------------------------------------------------------------ execute

def execute(
    argv: list[str],
    *,
    cwd: Path,
    stdin: BinaryIO | None,
    stdout: BinaryIO,
    stderr: BinaryIO,
    limits: Limits,
    env: dict[str, str],
    cancel: threading.Event | None = None,
) -> ExecResult:
    """Run argv to completion under `limits`. stdout/stderr must be open file objects."""
    result = ExecResult()
    try:
        helper = helper_path()
    except (OSError, RuntimeError) as e:
        result.internal_error = str(e)
        return result

    ids = _runner_ids()
    rfd, wfd = os.pipe()
    started = time.monotonic()
    try:
        proc = subprocess.Popen(
            [str(helper), str(wfd), *_prlimit_args(limits), *argv],
            cwd=cwd,
            stdin=stdin if stdin is not None else subprocess.DEVNULL,
            stdout=stdout,
            stderr=stderr,
            env=env,
            close_fds=True,
            pass_fds=(wfd,),
            process_group=0,
            user=ids[0] if ids else None,
            group=ids[1] if ids else None,
            extra_groups=[] if ids else None,
        )
    except OSError as e:
        os.close(rfd)
        os.close(wfd)
        result.internal_error = f"could not start process: {e}"
        return result
    os.close(wfd)

    with os.fdopen(rfd, "r") as report:
        first = report.readline().split()
        if len(first) != 2 or first[0] != "pid":
            proc.wait()
            result.internal_error = "launcher failed to start the program"
            return result
        pid = int(first[1])

        done = threading.Event()
        kill_cpu_at = (limits.cpu_seconds + config.EXTRA_TIME_SECONDS) if limits.cpu_seconds is not None else None

        def kill(reason: str) -> None:
            setattr(result, reason, True)
            try:
                os.killpg(pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass

        def watchdog() -> None:
            deadline = started + limits.wall_seconds
            while not done.wait(0.02):
                if cancel is not None and cancel.is_set():
                    return kill("cancelled")
                if time.monotonic() > deadline:
                    return kill("killed_wall")
                if kill_cpu_at is not None:
                    cpu = _proc_cpu_seconds(pid)
                    if cpu is not None and cpu > kill_cpu_at:
                        return kill("killed_cpu")
                if limits.rss_kill_bytes is not None:
                    rss = _proc_rss_bytes(pid)
                    if rss is not None and rss > limits.rss_kill_bytes:
                        return kill("killed_rss")

        dog = threading.Thread(target=watchdog, daemon=True)
        dog.start()
        last = report.readline().split()  # blocks until the launcher has reaped the program
        done.set()

    proc.wait()
    try:  # anything the program left running in its process group
        os.killpg(pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
    dog.join(timeout=1)
    result.wall_seconds = time.monotonic() - started

    if len(last) != 6 or last[0] != "exit":
        result.internal_error = f"launcher exited unexpectedly (status {proc.returncode})"
        return result
    code, sig, user_us, sys_us, rss_kb = map(int, last[1:])
    result.cpu_seconds = (user_us + sys_us) / 1e6
    result.max_rss_kb = rss_kb
    if sig:
        result.signal = sig
    else:
        result.exit_code = code
    if result.signal == signal.SIGXCPU or (result.signal == signal.SIGKILL and kill_cpu_at is not None
                                           and result.cpu_seconds > kill_cpu_at):
        result.killed_cpu = True
    return result
