# CF IDE

A local, single-user IDE for Codeforces-style problems. Write code in the browser, keep input and expected-output cases beside it, and press Run. Each case gets a verdict (AC, WA, TLE, MLE, RE, OLE, CE), CPU time, peak memory, and a diff around the first mismatch.

- **Backend:** Python (FastAPI). It compiles once, runs every case under resource limits, and streams results over Server-Sent Events.
- **Frontend:** React and Monaco (the VS Code editor), bundled locally with no CDN.
- **Storage:** SQLite, holding problems, cases, code and templates.

## Run it

### With Docker (recommended on macOS)

```sh
docker compose up --build
```

Open http://localhost:8000. Problems and code persist in the `cfide-data` volume.

The image is Debian 13, which ships GCC 14, close to Codeforces' G++23 14.2. It also includes Python 3 and Java 21, plus PyPy 3 when Debian packages it. Build with `--build-arg WITH_JAVA=0` or `--build-arg WITH_PYPY=0` to leave those out. Languages are detected at startup, so anything missing is hidden.

### Without Docker (Linux only)

You need `g++`, `gcc`, `python3` (3.11 or newer), `prlimit` (util-linux) and Node 20 or newer. Java and PyPy are optional.

```sh
cd frontend && npm ci && npm run build && cd ..
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python -m app            # http://localhost:8000
```

macOS can't run the backend natively. Apple's `g++` is Clang, `-static` and RLIMIT_AS don't behave the same, and there's no `/proc`. Use Docker on a Mac.

### Frontend development

Run the backend as above, then `cd frontend && npm run dev` and open http://localhost:5173. Vite proxies `/api` to port 8000.

## Using it

| Action | Keys |
| --- | --- |
| Run every case | Ctrl/⌘ + Enter |
| Rerun only cases that didn't pass | Ctrl/⌘ + Shift + Enter |
| Save now (it also autosaves) | Ctrl/⌘ + S |

- **Leave Expected output empty** to just run a case. It shows as "Ran without a check", and **Use as expected output** copies the program's output into the case.
- **Compare** picks the checker: tokens (whitespace ignored, like testlib's `wcmp`), tokens ignoring case, numbers with an absolute-or-relative tolerance, lines, or exact.
- **G++20 debug: ASan + UBSan** builds with sanitizers and `_GLIBCXX_DEBUG`. Out-of-bounds access, signed overflow and similar bugs come back as RE with the line marked in the editor. Times and memory in this mode aren't representative.
- **Save as template** stores the editor's code as the starting code for that language.

### Importing problems with Competitive Companion

Install the [Competitive Companion](https://github.com/jmerle/competitive-companion) browser extension. On a Codeforces problem page, click its green plus icon. The problem's name, limits and sample tests show up here, and the problem opens automatically. Importing a problem you already have replaces its tests and limits but keeps your code.

The app listens for the extension on port **27121**. That's one of the extension's built-in ports (the one it uses for the CPH VS Code extension), so nothing needs configuring. If you also run CPH, set `CFIDE_CC_PORT` to another port and add that port as a custom port in the extension's settings.

## How verdicts are decided

Rules are checked in this order for each case:

1. **CE:** the compiler failed. Errors and warnings are marked in the editor.
2. **TLE:** CPU time went over the limit. The program is killed at limit + 0.5 s so the real time can be shown. A program that uses little CPU but exceeds the wall-clock limit (2 × TL + 1 s) is also TLE, flagged as "may be waiting for input or sleeping".
3. **MLE:** peak RSS went over the limit. A crash caused by a failed allocation also counts (`std::bad_alloc`, `MemoryError`, `OutOfMemoryError`, or a crash within 5% of the limit).
4. **OLE:** output went over 64 MB.
5. **RE:** the program died from a signal or exited non-zero. The signal is explained, and Python and Java crashes are mapped to a line.
6. **AC or WA:** decided by the selected checker. On WA, the diff shows the lines around the first mismatch.

**How it measures:**

- Programs start through a small C launcher (`backend/app/cfide_exec.c`). Linux keeps a process's peak memory across `exec`, so a program forked straight from the Python server would report the server's ~30 MB as its own. With the launcher, a trivial C++ program reports about 2 MB.
- Limits are applied with `prlimit`: CPU, address space (memory limit + 64 MB, native programs only), a stack as large as the memory limit (Codeforces gives 256 MiB), file size, and process count.
- Java and PyPy reserve large address ranges up front, so they're policed by peak RSS instead. Java also gets `-Xmx<limit>M`, as on Codeforces.

## How results differ from Codeforces

These are local verdicts. Codeforces judges on Windows with different hardware, and some problems use special checkers that accept any valid answer. Treat times as relative, and be wary of anything close to the limit. The compile flags match Codeforces' published command lines, except `-Wl,--stack`, which is a Windows-only linker option; the stack is set at run time instead.

## Configuration

All settings are optional environment variables.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CFIDE_PORT` | 8000 | UI and API port |
| `CFIDE_CC_PORT` | 27121 | Competitive Companion port, `0` to disable |
| `CFIDE_HOST` | 127.0.0.1 | Bind address (`0.0.0.0` inside Docker) |
| `CFIDE_DATA_DIR` | `backend/data` | SQLite location |
| `CFIDE_WORK_DIR` | `/tmp/cfide` | Compile cache and per-case scratch space |
| `CFIDE_RUNNER_UID` | unset | When the server runs as root, run programs as this uid (Docker uses 10001) |
| `CFIDE_PARALLEL_CASES` | 1 | Cases run at once; 1 gives the steadiest timings |
| `CFIDE_OUTPUT_LIMIT_MB` | 64 | Output limit (OLE) |

## Security

The server compiles and runs whatever it's sent. The rlimit runner measures accurately but doesn't isolate the filesystem or network. It's built for running your own code on your own machine:

- It listens on localhost only.
- It rejects requests with an unknown `Host` header, which blocks DNS rebinding.
- It requires a custom header on every state-changing API call, so other websites open in your browser can't trigger runs.

Don't expose it to a network.

## Tests

```sh
cd backend && pip install -r requirements-dev.txt && python -m pytest -q
```

`tests/test_verdicts.py` is the golden corpus. Each program has a known verdict: AC, WA, CPU-bound TLE, sleeping TLE, touched-memory MLE, `bad_alloc` MLE, SIGSEGV/SIGFPE/SIGABRT/exit-code RE, 10⁶-deep recursion, OLE, the float checker, cancellation, sanitizer line numbers, and Python and Java verdicts.

## Layout

```
backend/app/
  __main__.py     starts one server on the UI port and the Companion port
  main.py         HTTP API, SSE streams, Companion import, request guard
  judge.py        compile cache, per-case run, verdict rules, run events
  sandbox.py      prlimit + launcher + watchdog (wall/CPU/RSS/cancel)
  cfide_exec.c    fork/exec/wait4 launcher that reports clean rusage
  languages.py    language detection and Codeforces-style command lines
  checkers.py     tokens / tokens_ci / float / lines / exact
  diff.py         side-by-side window around the first mismatch
  store.py        SQLite persistence
frontend/src/
  App.tsx         state, runs, autosave, layout
  components/     CodeEditor (Monaco), VerdictStrip, CaseCard, DiffView
```
