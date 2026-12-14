# AlgoForce

A browser IDE for Codeforces-style problems. Write C++ next to your test cases, press Run, and get a verdict for each case (AC, WA, TLE, MLE, RE, OLE, CE) with run time, memory, and a diff around the first mismatch.

Everything runs in the browser. C++ is compiled by Clang running as WebAssembly, and your code and test cases are saved in the browser, so a reload picks up where you left off. Under the editor there is a Linux terminal with `bash` and `g++`, also running inside the tab. The site is a set of static files on Cloudflare Pages' free plan, with no server behind it.

Live site: https://algoforce.pages.dev

## Using it

| Action | Keys |
| --- | --- |
| Run every case | Ctrl/⌘ + Enter |
| Rerun only the cases that didn't pass | Ctrl/⌘ + Shift + Enter |
| Download the code as a `.cpp` file | Ctrl/⌘ + S |
| Show or hide the terminal | Ctrl + ` |

- **C++23 or C++20:** pick the standard from the menu next to the problem name. New problems start with C++23, and the choice is saved with the problem.
- **Leave Expected output empty** to just run a case. It shows as "Ran without a check", and **Use as expected output** copies the program's output into the case. The button is turned off when the output was longer than 64 KB, because only the first 64 KB is kept.
- **Settings** (top right) holds two kinds of options:
  - for the open problem: the time limit, the memory limit, and how output is compared (tokens with whitespace ignored, tokens ignoring case, numbers with a tolerance, lines ignoring trailing spaces, or exact). These are saved with the problem;
  - for the editor: autocomplete suggestions, automatic closing of brackets and quotes, tab size (2 or 4 spaces), font size, and the starting template. **Edit template** opens a window where you can change the code new problems start with, then **Save** it or **Restore default**. These are remembered in this browser.
- **Download .cpp** saves the editor's code as a file named after the problem, or `solution.cpp` if it has no name, ready to submit.
- **New problem** clears the code, the cases and the problem's settings. If there is anything to lose, it asks first.
- **Your work is saved in this browser.** The code, the cases, the problem's name and its settings are saved as you type, and come back when you reload or reopen the site. Run results aren't kept, so run again after a reload.
  - Saved work stays in this browser on this device. Clearing the site's data, or browsing in a private window and closing it, deletes it.
  - If the site is open in two tabs, the tab you changed last is what's saved.
  - If the browser won't let the site store data, or storage is full, the bar shows **Not saved** next to the problem name. Hover over it for the reason, and download your code before you leave.
- **Terminal:** the panel under the editor is a Debian Linux shell with `bash`, `g++` and the usual command-line tools, running inside the tab. Nothing is sent to a server.
  - Press **Start terminal** the first time. Linux downloads as it's needed, so the first start and the first `g++` can take a minute. After that it starts by itself whenever the panel is open.
  - `~/algoforce` holds the editor's code as `main.cpp` and each case as `1.in`, `2.in`, ..., with expected output as `1.ans`, `2.ans`, .... They follow the editor as you type and are read-only in the terminal, so edit code in the editor. For example: `g++ -std=c++23 -O2 main.cpp -o main && ./main < 1.in`.
  - Files you create yourself are kept in this browser between visits. **Reset Linux** deletes them and starts Linux fresh.
  - Drag the panel's top edge to resize it. Ctrl + ` hides and shows it.
  - The terminal's `g++` is GCC for 32-bit Linux. It is separate from the Clang that **Run** uses, and much slower. There is no internet access inside it.

## Deploying to Cloudflare Pages

You need:

- Node.js 20.19 or newer, or 22.12 or newer (`node --version` shows yours)
- A free Cloudflare account

Run each command from the repository folder, one at a time.

1. Install the dependencies:

   ```bash
   npm ci
   ```

2. Run the tests. This is optional and takes under a minute:

   ```bash
   npm test
   ```

3. Sign in to Cloudflare. A browser tab opens where you approve access:

   ```bash
   npx wrangler@4 login
   ```

4. Create the Pages project. You only do this once:

   ```bash
   npx wrangler@4 pages project create algoforce --production-branch main
   ```

   If the name `algoforce` is taken, pick another and use it in three places: this command, `name` in `wrangler.toml`, and `--project-name` in the `deploy` script in `package.json`.

5. Build and upload the site:

   ```bash
   npm run deploy
   ```

   Wrangler prints the site's address when the upload finishes.

### Checking a deploy

Open the site and press Run. The first Run downloads about 26 MB of compiler, and later visits load it from the browser's cache. To confirm the cache rule is active:

```bash
curl -sI https://algoforce.pages.dev/clang/22.0.0-git20695-13/llvm.core.wasm.bin
```

The response should include `cache-control: public, max-age=31536000, immutable`. The folder name is the version of the `@yowasp/clang` package.

The terminal needs the page to be cross-origin isolated. To confirm those headers are served:

```bash
curl -sI https://algoforce.pages.dev/ | grep -i cross-origin
```

The response should include `cross-origin-opener-policy: same-origin` and `cross-origin-embedder-policy: require-corp`.

### Deploying automatically from GitHub

Every push to `main` runs `.github/workflows/deploy.yml` on GitHub Actions. It installs the dependencies, runs the tests, and deploys. If a test fails, nothing is deployed. Pushes that change only `README.md` or `LICENSE` don't deploy. To deploy by hand, open the repository's **Actions** tab, choose **Deploy**, then **Run workflow**.

The workflow needs two repository secrets. Set them up once:

1. In the Cloudflare dashboard, open **Account API tokens** and choose **Create Token**, then **Custom Token**. Give it the permission **Account → Cloudflare Pages → Edit**, create it, and copy the token.

2. Print your account ID:

   ```bash
   npx wrangler@4 whoami
   ```

3. On GitHub, open the repository's **Settings → Secrets and variables → Actions** and add two repository secrets: `CLOUDFLARE_API_TOKEN` with the token, and `CLOUDFLARE_ACCOUNT_ID` with the account ID.

### Publishing changes

Push to `main`, and the workflow deploys the change. Running `npm run deploy` on your own machine still works too.

To check a change online first without touching the live site, upload it as a preview. Build it:

```bash
npm run build
```

Then upload it:

```bash
npx wrangler@4 pages deploy dist --project-name algoforce --branch preview
```

Wrangler prints a separate preview address.

While editing code, `npm run dev` serves the app at http://localhost:5173 and reloads it on every save.

### Updating the compiler

```bash
npm update @yowasp/clang
```

Then run `npm test` before deploying. The stack-check tests compile real programs with the new compiler and fail if its output can no longer be instrumented.

## How verdicts are decided

Before any case runs, a compile error gives **CE** for every case, with errors and warnings marked in the editor. Global and static data larger than the memory limit gives **MLE** for every case.

Each case is then checked in this order:

1. **TLE:** the run took longer than the time limit × 2. A run is stopped at that limit plus 0.5 s.
2. **OLE:** the program printed more than 64 MB.
3. **MLE:** memory went over the limit, or an allocation failed (`std::bad_alloc`, or an abort within 5% of the limit).
4. **RE:** the program crashed. The reason names the cause: out-of-bounds access (SIGSEGV), division by zero (SIGFPE), abort or failed assert (SIGABRT), stack overflow, recursion too deep for the browser, or a non-zero exit code.
5. **AC or WA:** decided by the Compare mode. On WA, the diff shows the lines around the first mismatch.

A case with no expected output is shown as **Ran** instead of AC or WA. A case skipped because the run reached its 2-minute budget is shown as **Stopped**.

## Limits

Programs run in your own browser tab, so these caps keep one program from hanging or crashing the page:

| Limit | Value | Why |
| --- | --- | --- |
| Time limit per case | 100 to 10,000 ms | A case is stopped at the time limit × 2 + 0.5 s, so at most 20.5 s |
| Memory limit | 16 to 1024 MB | The program's memory is capped at the limit plus its stack (at most 64 MB) |
| Cases per problem | 20 | |
| Whole run | 2 minutes | Cases not started by then are skipped, so a run ends within about 2 minutes plus one case |
| Output | 64 MB | Longer output gives OLE |

Every program runs in a background worker that is shut down when its case ends, so the page stays responsive even during an infinite loop.

## How it differs from Codeforces

- **Compiler:** Clang 22 targeting WebAssembly, with `-std=c++23` (or `-std=c++20`) and `-O2 -flto=thin -DONLINE_JUDGE -fno-exceptions`. That means:
  - no `try`/`catch`;
  - no `<ext/pb_ds>`;
  - `long` and `size_t` are 32-bit;
  - writing through a null pointer doesn't crash;
  - `<bits/stdc++.h>` is a stand-in that includes the common standard headers but no threading headers. In C++23 it also includes `<print>`, `<expected>`, `<mdspan>`, `<flat_map>` and `<flat_set>`;
  - the standard library is LLVM's libc++, which doesn't have `views::enumerate`, `views::chunk`, `views::slide`, `views::stride`, `views::cartesian_product`, `<generator>` or `<stacktrace>` yet. `std::print`, `std::expected`, `ranges::to`, `views::zip`, `views::adjacent`, `ranges::fold_left` and deducing `this` work.
- **Time:** wall-clock time in your browser, roughly 2× slower than native. The time limit is therefore doubled.
- **Memory:** the figure shown excludes the reserved stack.
- **Stack:** a quarter of the memory limit, at most 64 MB. In Chrome, simple recursion fails beyond about 13,000 calls.
- **Browsers:** tested in Chromium only. Firefox and Safari are untested.

## How it works

- **Toolchain download.** The compiler is the `@yowasp/clang` package (Clang and LLD built as WebAssembly). Cloudflare Pages rejects any file over 25 MiB, and the main compiler file is about 74 MB. So `scripts/prepare-clang.mjs` stores each toolchain file gzipped as `.bin`, and the browser unpacks it.
  - The largest `.bin` file is 21.6 MiB.
  - `.bin` is used rather than `.gz` because some servers add a compression header to `.gz` files.
- **ThinLTO.** Without link-time optimization, large zero-filled global arrays made builds very slow: a 38 MiB array took 37 s. Full LTO fixed that but cut the deepest reachable recursion by about a quarter, so builds use ThinLTO (`-flto=thin`).
- **Stack overflow.** The linker places the stack at the bottom of memory, growing toward address 0. An overflow wrapped the stack pointer to the top of the 4 GiB address space, which crashed the whole Chrome tab.
  - `src/judge/stackcheck.ts` rewrites each compiled program to check the stack pointer after every change. An overflow then stops the program with "stack overflow".
  - A program the rewriter can't handle runs unchecked.
- **Recursion depth.** Where the browser supports JSPI (`WebAssembly.promising`), the program runs on its own stack. In Chromium this raised the limit from about 7,000 to about 13,000 simple calls.
- **Output.** Standard output is presented to the program as a file, so it is buffered the way it is when a judge redirects output. Output is compared inside the worker that ran the program, so large outputs don't freeze the page.
- **DOMPurify.** Monaco imports its own bundled copy of DOMPurify 3.4.17, which has two known `SAFE_FOR_TEMPLATES` bypasses.
  - `overrides` in `package.json` raises Monaco's npm dependency to 3.5.1.
  - The `use-npm-dompurify` plugin in `vite.config.ts` points Monaco's import of its bundled copy at that package, in both the build and the dev server.
  - Remove both once Monaco ships DOMPurify 3.5.0 or later.
- **Terminal.** The terminal runs [CheerpX](https://cheerpx.io), the engine behind [WebVM](https://webvm.io), which runs 32-bit x86 Linux programs as WebAssembly.
  - `src/terminal/session.ts` loads CheerpX from Leaning Technologies' CDN when the terminal starts. It streams the Debian disk image that WebVM uses from `disks.webvm.io`, and keeps changes and downloaded blocks in this browser's IndexedDB.
  - The editor's files are written to an in-memory folder mounted at `/algoforce`. `src/terminal/files.ts` holds a `bash` startup file that links them into `~/algoforce` before each prompt and passes on the panel's size.
  - CheerpX needs `SharedArrayBuffer`, so `public/_headers` makes every page cross-origin isolated (`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`). `vite.config.ts` sends the same headers in `npm run dev` and `vite preview`.
  - CheerpX is proprietary. Its licence lets individuals use it for free, including in public-facing projects; organisations need a commercial licence.
- **Stop.** Stopping a run discards the compile worker. The already-loaded compiler is handed to the next worker, so compiling again doesn't download it again.

## Project layout

| Path | What it is |
| --- | --- |
| `src/App.tsx` | The page: problem bar, editor, test cases, verdicts |
| `src/api.ts` | The C++ language settings, the starting template and a fresh problem; run entry points used by the page |
| `src/components/` | Editor, case cards, verdict card, diff view, terminal panel, settings and template windows |
| `src/prefs.ts` | Editor settings and the starting template, saved in this browser |
| `src/storage.ts` | Saves the open problem (code, cases, settings) in this browser's IndexedDB and restores it on load |
| `src/layout.ts` | The terminal panel's size and whether it's open, saved in this browser |
| `src/terminal/` | The Linux terminal: starting CheerpX, the shell, and the files it shares with the editor |
| `src/judge/runner.ts` | Compiles once, runs each case in its own worker, enforces limits, reports verdicts |
| `src/judge/compile.worker.ts` | Runs Clang in a worker and loads the toolchain |
| `src/judge/run.worker.ts` | Runs one test case and checks its output |
| `src/judge/classify.ts` | Turns what a run observed into a verdict and a reason |
| `src/judge/checkers.ts`, `diff.ts` | Compare modes and the mismatch diff |
| `src/judge/stackcheck.ts` | Adds the stack-overflow check to compiled programs |
| `src/judge/flags.ts`, `limits.ts`, `header.ts` | Compiler flags; stack size and the run limits; the stand-in `<bits/stdc++.h>` |
| `scripts/prepare-clang.mjs` | Copies the compiler into `public/clang/` as gzip files; runs before `dev` and `build` |
| `public/_headers` | Cloudflare rules: cross-origin isolation for every page, and a year-long cache for the compiler |
| `wrangler.toml` | Cloudflare Pages project name and output folder |
| `.github/workflows/deploy.yml` | Tests and deploys every push to `main` |

## Not supported yet

- Languages other than C++
- Importing problems from Codeforces
- Interactive problems
