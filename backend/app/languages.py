"""Language definitions, modelled on Codeforces' published command lines.

Codeforces compiles C++ with
    g++ -Wall -Wextra -Wconversion -static -DONLINE_JUDGE -Wl,--stack=268435456 -O2 -std=c++20
`-Wl,--stack` is a Windows (PE) linker option that Linux `ld` rejects, so it is
dropped here; the 256 MiB stack is set with RLIMIT_STACK at run time instead.

Available languages are detected at startup from the tools installed on PATH.
"""

from __future__ import annotations

import re
import shlex
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable


@dataclass(frozen=True)
class RunContext:
    build_dir: Path          # directory holding the source and compiled output
    source_name: str         # e.g. "main.cpp" or "Main.java"
    memory_limit_mb: int


@dataclass(frozen=True)
class Language:
    id: str
    name: str
    monaco: str                                    # Monaco editor language id
    version: str
    source_name: Callable[[str], str]              # source code -> file name
    compile_argv: Callable[[str], list[str]] | None  # file name -> compiler argv
    run_argv: Callable[[RunContext], list[str]]
    compile_display: str | None
    run_display: str
    # Native programs get RLIMIT_AS (limit + slack). VMs (JVM, PyPy) reserve large
    # address ranges up front, so they are policed by peak RSS instead.
    limit_address_space: bool
    max_processes: int
    env: dict[str, str] = field(default_factory=dict)
    debug: bool = False   # sanitizer build: timings and memory are not representative
    notes: str = ""

    def public(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "monaco": self.monaco,
            "version": self.version,
            "compile": self.compile_display,
            "run": self.run_display,
            "debug": self.debug,
            "notes": self.notes,
            "template": TEMPLATES.get(self.monaco, ""),
        }


TEMPLATES = {
    "cpp": """#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    return 0;
}
""",
    "python": """import sys
input = sys.stdin.readline


def main():
    pass


main()
""",
    "java": """import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        PrintWriter out = new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)));

        out.flush();
    }
}
""",
}

CLEAN_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"


def _output(argv: list[str]) -> str | None:
    try:
        r = subprocess.run(argv, capture_output=True, text=True, timeout=20,
                           env={"PATH": CLEAN_PATH, "LANG": "C.UTF-8"})
    except (OSError, subprocess.TimeoutExpired):
        return None
    return (r.stdout + r.stderr).strip()


def _probe_cpp(flags: list[str], run: bool = False, env: dict | None = None) -> bool:
    """Compile (and optionally run) a trivial program with the given flags."""
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "probe.cpp"
        src.write_text("#include <iostream>\n#include <vector>\nint main(){std::vector<int> v(3); std::cout << v.size();}\n")
        try:
            c = subprocess.run(["g++", *flags, str(src), "-o", str(Path(d) / "probe")],
                               capture_output=True, timeout=60, env={"PATH": CLEAN_PATH})
            if c.returncode != 0:
                return False
            if run:
                r = subprocess.run([str(Path(d) / "probe")], capture_output=True, timeout=20,
                                   env={"PATH": CLEAN_PATH, **(env or {})})
                return r.returncode == 0 and r.stdout == b"3"
        except (OSError, subprocess.TimeoutExpired):
            return False
    return True


_JAVA_CLASS = re.compile(r"public\s+(?:(?:final|abstract)\s+)*class\s+([A-Za-z_$][\w$]*)")


def java_source_name(source: str) -> str:
    m = _JAVA_CLASS.search(source)
    return f"{m.group(1) if m else 'Main'}.java"


def detect_languages() -> dict[str, Language]:
    langs: dict[str, Language] = {}

    if shutil.which("g++"):
        full = _output(["g++", "-dumpfullversion"]) or "?"
        try:
            major = int(full.split(".")[0])
        except ValueError:
            major = 0
        static = ["-static"] if _probe_cpp(["-static"]) else []
        base = ["-Wall", "-Wextra", "-Wconversion", *static, "-DONLINE_JUDGE", "-O2"]
        exp_lib = _output(["g++", "-print-file-name=libstdc++exp.a"]) or ""
        exp = ["-lstdc++exp"] if exp_lib.startswith("/") and Path(exp_lib).exists() else []
        note = "" if static else "Static linking unavailable here; binaries are dynamically linked."

        def cpp(std: str, extra_after: list[str]):
            def compile_argv(src: str) -> list[str]:
                return ["g++", *base, f"-std={std}", src, *extra_after, "-o", "main"]
            return compile_argv

        def run_native(ctx: RunContext) -> list[str]:
            return [str(ctx.build_dir / "main")]

        stdver = [("cpp20", "GNU G++20", "c++20", [])]
        if major >= 11:
            stdver.append(("cpp23", "GNU G++23", "c++23", exp))
        for lid, name, std, after in stdver:
            langs[lid] = Language(
                id=lid, name=f"{name} ({full})", monaco="cpp", version=full,
                source_name=lambda s: "main.cpp", compile_argv=cpp(std, after), run_argv=run_native,
                compile_display=shlex.join(cpp(std, after)("main.cpp")), run_display="./main",
                limit_address_space=True, max_processes=1, notes=note,
            )

        san = ["-std=c++20", "-g", "-O1", "-fsanitize=address,undefined", "-fno-omit-frame-pointer",
               "-D_GLIBCXX_DEBUG", "-D_GLIBCXX_DEBUG_PEDANTIC", "-DONLINE_JUDGE", "-Wall", "-Wextra"]
        san_env = {
            "ASAN_OPTIONS": "detect_leaks=0:handle_abort=1:abort_on_error=0",
            "UBSAN_OPTIONS": "print_stacktrace=1:halt_on_error=1",
        }
        if _probe_cpp(san, run=True, env=san_env):
            langs["cpp20-debug"] = Language(
                id="cpp20-debug", name=f"G++20 debug: ASan + UBSan ({full})", monaco="cpp", version=full,
                source_name=lambda s: "main.cpp",
                compile_argv=lambda src: ["g++", *san, src, "-o", "main"],
                run_argv=lambda ctx: [str(ctx.build_dir / "main")],
                compile_display=shlex.join(["g++", *san, "main.cpp", "-o", "main"]), run_display="./main",
                limit_address_space=False, max_processes=1, env=san_env, debug=True,
                notes="Finds out-of-bounds access, overflow and UB with line numbers. "
                      "Time and memory are not representative in this mode.",
            )

    if shutil.which("python3"):
        ver = (_output(["python3", "--version"]) or "Python ?").replace("Python ", "")
        langs["python3"] = Language(
            id="python3", name=f"Python 3 ({ver})", monaco="python", version=ver,
            source_name=lambda s: "main.py", compile_argv=None,
            run_argv=lambda ctx: ["python3", str(ctx.build_dir / ctx.source_name)],
            compile_display=None, run_display="python3 main.py",
            limit_address_space=True, max_processes=1, env={"PYTHONIOENCODING": "utf-8"},
        )

    if shutil.which("pypy3"):
        raw = _output(["pypy3", "--version"]) or "?"
        ver = raw.splitlines()[-1] if raw else "?"
        langs["pypy3"] = Language(
            id="pypy3", name=f"PyPy 3 ({ver})", monaco="python", version=ver,
            source_name=lambda s: "main.py", compile_argv=None,
            run_argv=lambda ctx: ["pypy3", str(ctx.build_dir / ctx.source_name)],
            compile_display=None, run_display="pypy3 main.py",
            limit_address_space=False, max_processes=1, env={"PYTHONIOENCODING": "utf-8"},
        )

    if shutil.which("javac") and shutil.which("java"):
        ver = (_output(["javac", "-version"]) or "javac ?").splitlines()[-1].replace("javac ", "")
        jflags = ["-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1", "-XX:NewRatio=5", "-Xms8M"]

        def java_run(ctx: RunContext) -> list[str]:
            return ["java", *jflags, f"-Xmx{ctx.memory_limit_mb}M", "-Xss64M", "-DONLINE_JUDGE=true",
                    "-Duser.language=en", "-Duser.region=US", "-cp", str(ctx.build_dir),
                    ctx.source_name.removesuffix(".java")]

        langs["java21"] = Language(
            id="java21", name=f"Java ({ver})", monaco="java", version=ver,
            source_name=java_source_name,
            compile_argv=lambda src: ["javac", "-encoding", "UTF-8", src],
            run_argv=java_run,
            compile_display="javac -encoding UTF-8 Main.java",
            run_display=shlex.join(["java", *jflags, "-Xmx{ML}M", "-Xss64M", "-DONLINE_JUDGE=true", "Main"]),
            # JVM threads count as processes; peak RSS includes JVM overhead.
            limit_address_space=False, max_processes=256,
            notes="Memory includes JVM overhead. CPU time sums all JVM threads.",
        )

    return langs
