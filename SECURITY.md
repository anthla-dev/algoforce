# Security

Skeletal is a set of static files. **Run** and the test cases compile and run C++ in the visitor's browser. There is no server of Skeletal's own and no account. Code, test cases and files are kept in the browser's storage for the site (IndexedDB, with a localStorage copy while a save is in flight).

The terminal is the one exception: `g++` and the programs it builds run on Compiler Explorer (`godbolt.org`), a free public service, so what the terminal compiles and runs leaves the machine. Until a terminal command compiles or runs something, the page makes no request to any site but Skeletal's own.

## What protects what

- **Programs run in a sandbox inside the sandbox.** For **Run**, compiled C++ is WebAssembly run in a Web Worker through a WASI shim that offers only standard input, output and error: no network, no page, no files. The memory limit is set in the program itself (`--max-memory` at link time, plus the stack). A run that passes its time limit has its worker terminated, and output stops at 64 MB.
- **The compiler is sandboxed the same way.** Clang runs as WebAssembly in a worker with a virtual file system that holds only the source, the `bits/stdc++.h` stand-in and its precompiled form, which the build makes with the same compiler.
- **Security headers** (`public/_headers`, also served by `vite preview`):
  - `Content-Security-Policy`: scripts, workers, styles and fonts only from Skeletal itself; requests only to Skeletal and `https://godbolt.org`; `'wasm-unsafe-eval'` for WebAssembly, but no `eval` and no inline scripts; no plugins; `frame-ancestors 'none'` so no other site can frame the page. `scripts/headers.test.ts` fails if any other host or source is added.
  - `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: same-origin`, so no other site's window or resource shares the page's process.
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and a `Permissions-Policy` that turns off the camera, microphone, location, payment and device APIs.
- **Output in the terminal**, from g++ or a program, can contain escape sequences, as in any terminal. Hyperlinks a program prints (OSC 8) open only if they are `http:` or `https:` links, after a confirmation, in a new tab with no link back to Skeletal. xterm.js is used without its clipboard add-on, so no escape sequence can write to the clipboard, and its window-manipulation reports stay off.
- **Saved data is checked when it's loaded.** Limits, the output check, the C++ standard, case ids, file names and sizes are all checked, and anything else is replaced or dropped, so a damaged save can't break the page.
- **No HTML from data.** Nothing user-supplied is inserted as HTML. Monaco's bundled DOMPurify is replaced with the npm release (`vite.config.ts`).
- **Dependencies** are locked in `package-lock.json`. `npm audit` reported no known vulnerabilities on 14 December 2026.

## The terminal and Compiler Explorer

- **What is sent.** A compile sends the file being compiled, the editor files it `#include`s (found by following `#include "…"` lines), and the flags typed after `g++`. A run sends the same, plus the input: the file after `<`, or what was typed before Ctrl+D. Other files, the test cases and the settings are never sent. Nothing is sent until a command compiles or runs.
- **How it is sent.** Each compile or run is one HTTPS request to `https://godbolt.org/api/compiler/g162/compile`, without cookies or a referrer, and with `allowStoreCodeDebug` off, which asks Compiler Explorer not to keep the code for debugging. Compiler Explorer may still cache builds and results, and its own privacy policy applies to what it receives, including the visitor's IP address.
- **Where it runs.** Compiler Explorer compiles and runs programs in its own sandbox (nsjail), on its machines. A program can do there whatever Compiler Explorer allows any visitor's program to do; nothing it does reaches the visitor's machine except its output.
- **What comes back** is only text: what g++ and the program printed, the exit code and the run time. The terminal shows it through the same xterm.js protections as above, and writes it to a file only when the command says `> FILE`. An answer that isn't in Compiler Explorer's form is refused.
- **Failures are shown.** If godbolt.org can't be reached, is busy, or turns a request down, the terminal says so. **Run** and the test cases don't depend on it.

Not covered, and worth knowing:

- Compiler Explorer is a third party, so code compiled in the terminal is only as private as Compiler Explorer keeps it. Code that must not leave the machine belongs in **Run**.
- Compiler Explorer's API is free and has no published limits; it may add rate limits or require authentication later, and the terminal would then report the refusal.

## Limits

| What | Limit |
| --- | --- |
| Time limit, memory limit | 100 ms to 10 s, 16 MB to 1024 MB |
| Test cases | 20, each input and expected output up to 8 MB |
| Files | 50, up to 4 MB each and 32 MB in all |
| Program output | 64 MB per run with **Run**; 1 MB in the terminal, which is what Compiler Explorer keeps |
| A terminal command | 16 KB; longer pastes are refused with a note |
| Problem name | 500 characters when saved; downloads are named with at most 100 |

## Audit of December 2026

The audit covered every path that reads text the user, a saved file or a running program controls. It added fuzz tests (`src/core/fuzz.test.ts`) and browser stress tests. These were found and fixed:

1. **A file named `constructor` or `toString` broke the page for good.** File lookups used `name in files`, which also finds names every object inherits. `code constructor` opened a tab whose content was a function, and the page went blank. The open tab was remembered, so it stayed blank after a reload. Lookups now check the file's own name only.
2. **A file named `__proto__` was silently lost.** Assigning that name changes an object's prototype instead of adding a key. The name is now refused.
3. **Terminal links could run script.** xterm.js's default handler opens any address a program prints, `javascript:` included, in a window that shares Skeletal's storage. Only web links open now.
4. **No content security policy, and the page could be framed.** Both are now set by the headers above.
5. **Breadcrumbs could freeze the editor.** Long runs of calls or keywords before a `{` made the matching take 2 to 8 seconds, on every cursor move. Only the last 300 characters are examined now, and every adversarial case in the tests takes under half a second.
6. **Pasting at the terminal prompt took quadratic time.** Each character rebuilt the whole line. Pasted text is now handled as one piece, commands are capped at 16 KB, and very long lines aren't written to the remembered history.
7. **Sizes had no ceiling.** A 32 MB test case made the browser run out of memory, and 50 files of 4 MB were saved whole on every keystroke. The limits above now apply when typing, pasting, writing from the terminal and loading a save.

Not changed, and worth knowing:

- Anything else served from the same origin could read the saved problem. Cloudflare Pages gives every project its own origin.
- With the site open in two tabs, the last change saved wins.
- The deploy workflow pins its GitHub Actions by version tag. Pinning them to commit hashes would guard against a tag being moved. The Cloudflare token is given only to the deploy step, after the tests.

## Reporting a problem

Please report security problems privately to the repository's owner rather than in a public issue.
