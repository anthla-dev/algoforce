# Security

Skeletal is a set of static files. Everything, compiling and running C++ included, happens in the visitor's browser. There is no server and no account. Code, test cases and files are kept in the browser's storage for the site (IndexedDB, with a localStorage copy while a save is in flight), and never leave the machine.

Until Linux is started, the page makes no request to any site but Skeletal's own. Starting Linux in the terminal loads the Linux engine, CheerpX 1.5.4, from `cxrtnc.leaningtech.com`, and reads the Linux disk from `disks.webvm.io`, both run by Leaning Technologies. Those servers see the visitor's IP address and which parts of the disk Linux reads. They never receive the code: the editor's files are handed to Linux inside the browser.

## What protects what

- **Programs run in a sandbox inside the sandbox.** For **Run**, compiled C++ is WebAssembly run in a Web Worker through a WASI shim that offers only standard input, output and error: no network, no page, no files. The memory limit is set in the program itself (`--max-memory` at link time, plus the stack). A run that passes its time limit has its worker terminated, and output stops at 64 MB.
- **The compiler is sandboxed the same way.** Clang runs as WebAssembly in a worker with a virtual file system that holds only the source, the `bits/stdc++.h` stand-in and its precompiled form, which the build makes with the same compiler.
- **Security headers** (`public/_headers`, also served by `vite preview`):
  - `Content-Security-Policy`: workers, styles and fonts only from Skeletal itself; scripts only from Skeletal and the Linux engine's host; requests only to Skeletal and the Linux engine's and disk's hosts; `'wasm-unsafe-eval'` for WebAssembly, but no `eval` and no inline scripts; no plugins; `frame-ancestors 'none'` so no other site can frame the page. `scripts/headers.test.ts` fails if any other host or source is added.
  - `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, which Linux needs for `SharedArrayBuffer`, and `Cross-Origin-Resource-Policy: same-origin`.
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and a `Permissions-Policy` that turns off the camera, microphone, location, payment and device APIs.
- **Output in the terminal** can contain escape sequences, as in any terminal. Hyperlinks a program prints (OSC 8) open only if they are `http:` or `https:` links, after a confirmation, in a new tab with no link back to Skeletal. xterm.js is used without its clipboard add-on, so no escape sequence can write to the clipboard, and its window-manipulation reports stay off.
- **Saved data is checked when it's loaded.** Limits, the output check, the C++ standard, case ids, file names and sizes are all checked, and anything else is replaced or dropped, so a damaged save can't break the page.
- **No HTML from data.** Nothing user-supplied is inserted as HTML. Monaco's bundled DOMPurify is replaced with the npm release (`vite.config.ts`).
- **Dependencies** are locked in `package-lock.json`. `npm audit` reported no known vulnerabilities on 14 December 2026.

## The Linux terminal

The terminal runs Debian in CheerpX, an x86 virtual machine that runs inside the page. Each choice below limits what the engine, Linux, or a program in Linux can reach.

- **The engine is trusted, so as little of it as possible.** CheerpX is proprietary code from a third party, and it runs in Skeletal's origin, so it can read what the page can: the saved problem and the settings.
  - It loads only after the visitor presses Enter in the terminal, which says that this downloads from Leaning Technologies. The browser then remembers the choice (`skeletal.linux` in localStorage), and Linux starts by itself whenever the terminal is shown. Visitors who never start it never load it.
  - It comes from one pinned address, `https://cxrtnc.leaningtech.com/1.5.4/cx.esm.js`, imported directly. The npm package's loader would need `eval`, which the policy forbids.
  - The policy lets the page send requests only to Skeletal, the engine's host and the disk's host, so even a changed engine couldn't send the code to any other site with `fetch`, `XMLHttpRequest` or a WebSocket.
  - Subresource integrity isn't used: the engine downloads its other files itself, so a hash of the first file wouldn't cover them. Pinning the version is the protection that applies.
- **Linux can't reach the network or the page.**
  - It gets no network interface, so programs can't reach the internet or the local network.
  - It sees only its disk, `/dev`, `/dev/pts`, `/proc`, `/sys`, and a read-only folder with the editor's files. It gets no `WebDevice`, so it can't read Skeletal's own files from the server either.
  - Bash runs as an ordinary user. The disk's root password is the public WebVM default, but root inside Linux gives nothing outside it.
- **Into Linux go only the editor's files.** Their names are checked again before they're written. Skeletal's own control files start with `@`, which editor file names can't contain, so a file named `.bashrc` can't replace them, and bash's startup script skips any name with a `/`.
- **Out of Linux comes only terminal text.** Skeletal never reads a Linux file back into the page, and there is no escape sequence or other channel that makes the page act. The output goes through the same xterm.js protections as above.
- **What Linux keeps.** Changes to the disk, such as files made in Linux, compiled programs and bash's history, stay in this browser's IndexedDB under `skeletal-linux`. Clearing the site's data in the browser removes them.
- **Failures are shown.** If the policy blocks something the page itself asks for, the terminal names the blocked address and directive. Requests made from inside the engine's own workers report their failure only through the engine's error message.

Not covered, and worth knowing:

- The policy can't stop a script on the page from navigating the tab elsewhere, so a changed engine could still leak data that way. That is the trust given to the engine's host.
- If Leaning Technologies' servers are down, the terminal can't start. **Run** and the test cases don't use them.
- CheerpX's licence allows individuals to use it for free, including on public sites. A business using it needs a commercial licence.

## Limits

| What | Limit |
| --- | --- |
| Time limit, memory limit | 100 ms to 10 s, 16 MB to 1024 MB |
| Test cases | 20, each input and expected output up to 8 MB |
| Files | 50, up to 4 MB each and 32 MB in all |
| Program output | 64 MB per run |
| Problem name | 500 characters when saved; downloads are named with at most 100 |

## Audit of December 2026 (before the Linux terminal)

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
