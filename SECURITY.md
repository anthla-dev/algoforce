# Security

AlgoForce is a set of static files. Everything, compiling and running C++ included, happens in the visitor's browser. There is no server, no account, and no request to any site but AlgoForce's own. Code, test cases and files are kept in the browser's storage for the site (IndexedDB, with a localStorage copy while a save is in flight), and never leave the machine.

## What protects what

- **Programs run in a sandbox inside the sandbox.** Compiled C++ is WebAssembly run in a Web Worker through a WASI shim that offers only standard input, output and error: no network, no page, no files. The memory limit is set in the program itself (`--max-memory` at link time, plus the stack). A run that passes its time limit has its worker terminated, and output stops at 64 MB (the terminal shows the first 2 MB).
- **The compiler is sandboxed the same way.** Clang runs as WebAssembly in a worker with a virtual file system that holds only the source, the `bits/stdc++.h` stand-in and its precompiled form, which the build makes with the same compiler. Flags typed in the terminal can't reach anything else, `-Wl,` options are dropped, and the memory limit always comes last.
- **Security headers** (`public/_headers`, also served by `vite preview`):
  - `Content-Security-Policy`: scripts, workers, styles, fonts and requests only from AlgoForce itself; `'wasm-unsafe-eval'` for WebAssembly; no plugins; `frame-ancestors 'none'` so no other site can frame the page.
  - `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, which the terminal needs to wait for typed input, and `Cross-Origin-Resource-Policy: same-origin`.
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and a `Permissions-Policy` that turns off the camera, microphone, location, payment and device APIs.
- **Program output in the terminal** can contain escape sequences, as in any terminal. Hyperlinks a program prints (OSC 8) open only if they are `http:` or `https:` links, after a confirmation, in a new tab with no link back to AlgoForce.
- **Saved data is checked when it's loaded.** Limits, the output check, the C++ standard, case ids, file names and sizes are all checked, and anything else is replaced or dropped, so a damaged save can't break the page.
- **No HTML from data.** Nothing user-supplied is inserted as HTML. Monaco's bundled DOMPurify is replaced with the npm release (`vite.config.ts`).
- **Dependencies** are locked in `package-lock.json`. `npm audit` reported no known vulnerabilities on 14 December 2026.

## Limits

| What | Limit |
| --- | --- |
| Time limit, memory limit | 100 ms to 10 s, 16 MB to 1024 MB |
| Test cases | 20, each input and expected output up to 8 MB |
| Files | 50, up to 4 MB each and 32 MB in all |
| Program output | 64 MB per run, 2 MB shown in the terminal |
| A terminal command | 16 KB; longer pastes are refused with a note |
| Problem name | 500 characters when saved; downloads are named with at most 100 |

## Audit of December 2026

The audit covered every path that reads text the user, a saved file or a running program controls. It added fuzz tests (`src/core/fuzz.test.ts`) and browser stress tests. These were found and fixed:

1. **A file named `constructor` or `toString` broke the page for good.** File lookups used `name in files`, which also finds names every object inherits. `code constructor` opened a tab whose content was a function, and the page went blank. The open tab was remembered, so it stayed blank after a reload. Lookups now check the file's own name only.
2. **A file named `__proto__` was silently lost.** Assigning that name changes an object's prototype instead of adding a key. The name is now refused.
3. **Terminal links could run script.** xterm.js's default handler opens any address a program prints, `javascript:` included, in a window that shares AlgoForce's storage. Only web links open now.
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
