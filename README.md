# Skeletal

A browser IDE for Codeforces-style problems. Write C++ next to your test cases, press Run, and get a verdict for each case (AC, WA, TLE, MLE, RE, OLE, CE) with run time, memory, and a diff around the first mismatch.

Everything runs in the browser. C++ is compiled by Clang running as WebAssembly, and your code and test cases are saved in the browser, so a reload picks up where you left off. The page looks like VS Code 1.150 with its default Dark 2026 theme, and the code editor uses VS Code's Dark+ colours: the same editor font, syntax colours and layout, with the test cases, the compiler output and a contest terminal in tabs you can drag wherever you like. The site is a set of static files on Cloudflare Pages' free plan, with no server behind it.

Live site: https://skeletal.pages.dev

## Using it

| Action | Keys |
| --- | --- |
| Run every case (or **Run all cases** in Test cases) | Ctrl/⌘ + Enter |
| Rerun only the cases that didn't pass | Ctrl/⌘ + Shift + Enter |
| Download the code as a `.cpp` file | Ctrl/⌘ + S |
| Open the terminal, or fold away the area it's in | Ctrl + ` |

- **C++23 or C++20:** pick the standard from the menu just before the problem name, at the top left. New problems start with C++23, and the choice is saved with the problem.
- **Leave Expected output empty** to just run a case. It shows as "Ran without a check", and **Use as expected output** copies the program's output into the case. The button is turned off when the output was longer than 64 KB, because only the first 64 KB is kept.
- **Settings** (top right) holds three kinds of options. Each group has **Reset to defaults**, which is greyed out when nothing in it has changed.
  - For the open problem: the time limit, the memory limit, and how output is compared (tokens with whitespace ignored, tokens ignoring case, numbers with a tolerance, lines ignoring trailing spaces, or exact). These are saved with the problem. Resetting them leaves the code, the cases and the name alone.
  - For the editor: autocomplete suggestions, automatic closing of brackets and quotes, the minimap beside the code, tab size (2 or 4 spaces), font size, and the starting template. **Edit template** opens a window where you can change the code new problems start with, then **Save** it or **Restore default**. These are remembered in this browser. Resetting asks first if you have a custom template.
  - The panels: switches to turn off **Test cases**, **Output** and **Terminal** if you don't use them. The editor and the Explorer always stay. A panel you turn off is gone everywhere: Ctrl/⌘ + Enter doesn't run with Test cases off, a failed compile doesn't open Output when it's off, Ctrl + ` does nothing with Terminal off, and the status bar leaves out what it would show. Turning off Test cases stops a run in progress, and turning off Terminal stops whatever is running in it. A panel you turn back on comes back in its usual place. These switches are remembered in this browser. **Reset to defaults** turns every panel back on and puts the Explorer back on the left, the test cases on the right, and the output and terminal at the bottom; **Reset layout** on a tab's right-click menu moves the panels back but leaves the switches alone.
- **Download .cpp** saves the editor's code as a file named after the problem, or `Untitled-problem.cpp` if it has no name, ready to submit.
- **New problem** clears the code, the cases, the files and the problem's settings. If there is anything to lose, it asks first. It also stops anything running in the terminal, forgets compiled programs, and starts the editor's undo history afresh, so nothing from the old problem can come back.
- **Your work is saved in this browser.** The code, the cases, the problem's name and its settings are saved as you type, and come back when you reload or reopen the site. Run results aren't kept, so run again after a reload.
  - Saved work stays in this browser on this device. Clearing the site's data, or browsing in a private window and closing it, deletes it.
  - If the site is open in two tabs, the tab you changed last is what's saved.
  - If the browser won't let the site store data, or storage is full, the bar shows **Not saved** next to the problem name. Hover over it for the reason, and download your code before you leave.
- **Files and editor tabs.** Like tourist's `in1` open next to `sol.cpp`, test inputs can sit in tabs beside `main.cpp`.
  - The **+** at the right of the editor's tabs makes a new file named `in1` (then `in2`, …) and opens it, so you can paste a test straight in. The terminal reads it with `./main < in1`.
  - Double-click a tab (or press F2) to rename its file. The **×** closes a tab but keeps the file; middle-click closes too.
  - The **Explorer** (the file icon at the far left) lists `main.cpp` and every file, including ones the terminal wrote, such as `out1`. Click one to open it, or hover to rename or delete it.
  - A file ending in `.cpp` is highlighted as C++ and can be compiled in the terminal, so a brute force in `brute.cpp` works: `g++ brute.cpp -o brute`.
  - Files are saved with the problem, up to 50 of them, 4 MB each and 32 MB in all, and **New problem** clears them. A test case's input and expected output can each hold 8 MB. The open tabs are remembered in this browser.
- **Views and layout.** Besides the editor there are four views, each a tab:
  - **Explorer** lists the files, as above. It starts folded on the far left.
  - **Test cases** has the **Run all cases** button at the top, then the verdict and the cases. Starting a run shows it, as VS Code shows test results when a run starts.
  - **Output** shows what the compiler said during the last **Run**. Click a message to jump to its line. A count on the tab shows how many warnings or errors there are. If the code doesn't compile, Output is shown by itself.
  - **Terminal** is for compiling with your own warning flags and testing on your own input, apart from the cases.
  - **Moving views.** Drag a tab onto another tab to put it there, or within its own row to reorder. Drag it near the left, right or bottom edge of the editor to open it in that side bar or panel. You can also right-click a tab and choose where to move it. The terminal keeps everything on it when it moves.
  - **Folding.** The arrow at the right of each tab row folds that area away: the bottom panel folds down to its tabs, and a side bar folds to a strip of icons. Click an icon to open it again. Dragging an edge resizes an area, and dragging it most of the way closed folds it.
  - Ctrl + ` shows the terminal wherever it is, and pressing it again folds that area. The layout is remembered in this browser.
- **The status bar** at the bottom shows the compiler's error and warning counts and the last result. Click either to show its view. With Output turned off the counts stay but can't be clicked, and with Test cases turned off the last result isn't shown. On the right are the cursor's line and column, the tab size and the C++ standard.
- **Looks like VS Code.** The page uses VS Code's Dark 2026 colours and the code editor uses VS Code's Dark+ theme, with syntax colours that match what VS Code shows for C++ in Dark+ with the C/C++ extension. The editor uses VS Code's default font for your system (Consolas on Windows, Menlo on macOS, Droid Sans Mono on Linux) at its default size (14 px, or 12 px on macOS) and line height, with the same gutter, breadcrumbs, minimap and sticky scroll. The terminal uses the same font. Sizes and colours were checked against VS Code 1.150 itself, side by side in the same window size: the panels, tabs, status bar and editor line up to the pixel.
- **Terminal commands.** The editor's code is the file `main.cpp`. Type `help` in the terminal for a summary.
  - `g++ main.cpp -o main -O2 -Wall -Wextra -Wconversion ...` compiles with your flags. `gcc`, `c++` and `clang++` work too. Without `-std=`, it uses the standard picked next to the problem name. It compiles with the same in-browser Clang as **Run**, so:
    - GCC-only warnings (`-Wlogical-op`, `-Wduplicated-cond`) are skipped without complaint, and `-Wshift-overflow=2` becomes `-Wshift-overflow`;
    - variable-length arrays such as `int a[n]` compile without a warning, as with g++, here and on **Run**. `-pedantic` or `-Wvla` warns about them, as g++ does;
    - `-D_GLIBCXX_DEBUG` and `-D_GLIBCXX_ASSERTIONS` also turn on libc++'s checks, which stop the program with a message on an out-of-bounds index;
    - `-fsanitize=undefined` reports undefined behavior the way g++ does, one line per problem with its line and column, such as `main.cpp:13:8: runtime error: index 8 out of bounds for type 'int[n]'` or a signed overflow, and the program goes on. Each place is reported once. `-fno-sanitize-recover` stops at the first one with exit code 1;
    - `-fsanitize=address` catches out-of-bounds reads and writes on the heap, the stack and globals, use after free or after scope, double free and null pointers. It prints a report like GCC's: the kind of bug, the access, the functions it happened in, and which array or variable it hit, then exits with code 1. It works with `-fsanitize=undefined`. It has no allocation stack traces, line numbers or leak check, and it compiles a few seconds slower because it can't use the precompiled header. `-fsanitize=leak` and `-fsanitize=thread` aren't available and are skipped with a note;
    - Windows options such as `-Wl,--stack=...` are ignored. The stack is set by the memory limit.
  - `./main` (or just `main`) runs the program. Type its input; Ctrl+D ends the input and Ctrl+C stops the program. Output appears as the program prints it.
  - `./main < in1` reads the input from a file, and `> out1` saves the output to one. `time ./main < in1` also prints the run time and memory.
  - `code in1` opens a file in an editor tab, making it if it doesn't exist. `cat > in1` makes one in the terminal instead: paste or type it, then press Ctrl+D. `echo 5 > in1`, `ls`, `cat FILE` and `rm FILE` work too. Join commands with `&&` or `;`.
  - `g++ brute.cpp -o brute` compiles another `.cpp` file the problem has. Running a name that isn't a program, such as `sol < in1` when you compiled `main`, tells you the name you did compile.
  - Ctrl+V pastes and Ctrl+C copies what you've selected, as in VS Code's terminal; with nothing selected, Ctrl+C stops the program. Ctrl+Shift+V and Ctrl+Shift+C work too, and right-click pastes as before.
  - Like `g++`, a compile that has nothing to report prints nothing: the next `$` means the program is ready.
  - Input files are saved with the problem and cleared by **New problem**. Compiled programs last until you reload. Up and Down go through earlier commands, which are remembered between visits, and Tab completes names.

## Security

Everything runs in your browser, and nothing is sent anywhere. [SECURITY.md](SECURITY.md) covers how programs are sandboxed, the security headers, the size limits, and the December 2026 audit with what it fixed.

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
   npx wrangler@4 pages project create skeletal --production-branch main
   ```

   If the name `skeletal` is taken, pick another and use it in three places: this command, `name` in `wrangler.toml`, and `--project-name` in the `deploy` script in `package.json`.

5. Build and upload the site:

   ```bash
   npm run deploy
   ```

   Wrangler prints the site's address when the upload finishes.

### Checking a deploy

Open the site and press Run. The first Run downloads about 26 MB of compiler, then 16 MB (C++20) or 18 MB (C++23) of precompiled header. Later visits load both from the browser's cache. To confirm the cache rule is active:

```bash
curl -sI https://skeletal.pages.dev/clang/22.0.0-git20695-13/llvm.core.wasm.bin
```

The response should include `cache-control: public, max-age=31536000, immutable`. The folder name is the version of the `@yowasp/clang` package.

Typing input into a running program in the terminal needs the page to be cross-origin isolated. To confirm those headers are served:

```bash
curl -sI https://skeletal.pages.dev/ | grep -i cross-origin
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
npx wrangler@4 pages deploy dist --project-name skeletal --branch preview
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
- **Precompiled header.** Reading the standard headers took most of each compile. `scripts/prepare-clang.mjs` precompiles `src/workers/stdc++.h` for C++20 and C++23 with `-O2`. This takes about 25 s per standard, once, and is cached in `public/clang/`.
  - A compile uses it when the code starts with `#include <bits/stdc++.h>` (blank lines and comments before it are fine), the flags include `-O2`, and the standard is C++20 or C++23.
  - Any `-D` or `-U` macro must be an uppercase name the library headers never use, such as `LOCAL` or `ONLINE_JUDGE`. The build step lists the names they do use, `NDEBUG` and `N` among them. Names starting with `_`, such as `_GLIBCXX_DEBUG`, always compile without it.
  - Otherwise, or if Clang rejects it (which takes under 0.1 s), the code is compiled from source as before. The programs are byte-for-byte the same either way.
  - The browser downloads it at low priority alongside the compiler. A compile waits for it at most 3 s, once.
  - A Run's compile went from about 4 s to about 1 s in Chromium.
- **ThinLTO.** Without link-time optimization, large zero-filled global arrays made builds very slow: a 38 MiB array took 37 s. Full LTO fixed that but cut the deepest reachable recursion by about a quarter, so builds use ThinLTO (`-flto=thin`).
- **Stack overflow.** The linker places the stack at the bottom of memory, growing toward address 0. An overflow wrapped the stack pointer to the top of the 4 GiB address space, which crashed the whole Chrome tab.
  - `src/core/stackcheck.ts` rewrites each compiled program to check the stack pointer after every change. An overflow then stops the program with "stack overflow".
- **AddressSanitizer.** Clang instruments the program for `-fsanitize=address`, but has no runtime for WebAssembly, so `src/workers/asan.c` is one. The compile worker builds it once per visit and links it in.
  - Every 8 bytes of memory have one shadow byte that says how many of them the program may touch. The shadow for address `a` is at `a / 8`, so the program's memory starts above the shadow: `--global-base` leaves room for one seventh of the memory limit, and the memory limit stays the program's own. The stack sits after the globals, so the stack check compares against the stack's real bottom, `__stack_low`, instead of 0.
  - `malloc`, `free` and the other allocation functions are wrapped with `--wrap`. Each block gets redzones on both sides, and freed blocks wait in a 32 MB quarantine before reuse so that use after free is caught. Globals get redzones when they register, and the compiler marks stack redzones itself.
  - On a bad access, the runtime writes the report and calls the page's `backtrace` import. That reads the function names off a JavaScript stack trace, since the browser names WebAssembly frames, and prints them like GCC's `#0 ... in function`.
  - The time and memory that `time` prints leave the shadow out.
  - A program the rewriter can't handle runs unchecked.
- **Recursion depth.** Where the browser supports JSPI (`WebAssembly.promising`), the program runs on its own stack. In Chromium this raised the limit from about 7,000 to about 13,000 simple calls.
- **Output.** Standard output is presented to the program as a file, so it is buffered the way it is when a judge redirects output. Output is compared inside the worker that ran the program, so large outputs don't freeze the page.
- **Unused editor languages.** The `drop-unused-monaco` plugin in `vite.config.ts` replaces Monaco's other languages, its TypeScript, CSS, HTML and JSON services and its language server client with empty modules. Only C++ and plain text are used. The page never loaded them, but the build was 100 files and 14.9 MB; it is now 10 files and 5.2 MB.
- **DOMPurify.** Monaco imports its own bundled copy of DOMPurify 3.4.17, which has two known `SAFE_FOR_TEMPLATES` bypasses.
  - `overrides` in `package.json` raises Monaco's npm dependency to 3.5.1.
  - The `use-npm-dompurify` plugin in `vite.config.ts` points Monaco's import of its bundled copy at that package, in both the build and the dev server.
  - Remove both once Monaco ships DOMPurify 3.5.0 or later.
- **Terminal.** `src/services/shell.ts` is a small shell, drawn with xterm.js by `src/ui/widgets/terminal-session.ts`. It understands only the commands above.
  - `src/core/gpp.ts` turns a `g++` command line into Clang arguments, and the same compile worker as **Run** builds it. `src/services/compiler.ts` queues builds, so Run and the terminal never compile at the same time, and both share its cache of compiled programs.
  - Programs run in `src/workers/term.worker.ts`. Output is sent back in chunks as it's printed. `time` measures the program alone, as the test cases do.
  - When a program reads input that hasn't been typed yet, the worker waits on a `SharedArrayBuffer` with `Atomics.wait` until you press Enter or Ctrl+D. `SharedArrayBuffer` needs cross-origin isolation, so `public/_headers` serves every page with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, and `vite.config.ts` does the same for `npm run dev` and `vite preview`. Without those headers, the terminal asks for the whole input first and then runs.
- **Stop.** Stopping a run discards the compile worker. The already-loaded compiler is handed to the next worker, so compiling again doesn't download it again.

## Architecture

The code is in four layers, one folder each, and a layer imports only from the layers before it:

```
core ← workers
core ← services ← ui
```

| Folder | What goes there | It may use |
| --- | --- | --- |
| `src/core/` | Plain logic and data shapes: the problem, its files and limits, the run model, compiler flags, output checks, the saved format, the layout and the editor tabs. It touches no browser API, so the page, the workers and the Node tests all run it. | nothing outside `core/` |
| `src/workers/` | Code that runs in Web Workers: Clang, and running a program for a test case or for the terminal. | `core/` and `@bjorn3/browser_wasi_shim` |
| `src/services/` | Page code outside React: the stores, the workspace and every action the page takes, saving, the compile queue, the judge and the terminal's shell. Only this layer starts workers. | `core/` |
| `src/ui/` | React components. Effects live only in `ui/hooks/`, and Monaco and xterm only in `ui/widgets/`. | `core/`, `services/`, React, and in `ui/widgets/` Monaco and xterm |

`src/main.tsx` loads the saved work, creates the workspace and renders the page.

State lives in stores (`src/services/store.ts`). `src/services/workspace.ts` makes one each for the problem, the run, the editor settings, the panel switches, the layout, the editor tabs and the cursor, saves them, and holds the actions that change them. Components read a store with `useStore` and call workspace actions. They keep only view state, such as which dialog is open, and ask before anything that can't be undone.

`scripts/architecture.test.ts` checks these rules in every `npm test`, so a change that breaks one fails the tests and stops the deploy:

- each layer imports only the layers and packages it may;
- workers start only from `services/`, by URL;
- hooks only in `ui/hooks/`, and effects only there and in `ui/widgets/`;
- browser storage only through `src/services/storage.ts`;
- no page globals in `core/`;
- camelCase names, except `src/core/saved-problem.ts`, which keeps the saved format's snake_case so saved work still loads;
- refs passed as props, not with `forwardRef`;
- every export imported somewhere, and no import cycles;
- no comments.

Each failure says what to do instead. To add a rule, add a test there.

## Project layout

| Path | What it is |
| --- | --- |
| `src/core/problem.ts`, `files.ts`, `limits.ts` | The problem and its cases, file names and sizes, and every limit the page enforces or mentions |
| `src/core/saved-problem.ts` | Writes the saved format and checks everything it reads back |
| `src/core/run.ts`, `verdicts.ts`, `diagnostics.ts`, `format.ts` | Run events and the state they build, verdict names and their order, compiler messages, and how times and sizes are shown |
| `src/core/checkers.ts`, `diff.ts`, `classify.ts` | Compare modes, the mismatch diff, and turning what a run observed into a verdict and a reason |
| `src/core/toolchain.ts`, `pch.ts`, `stackcheck.ts`, `backtrace.ts` | Compiler flags, when a compile can use the precompiled header, the stack-overflow check added to compiled programs, and the function names in an AddressSanitizer report |
| `src/core/gpp.ts`, `command.ts` | Turning a `g++` command line into Clang arguments, and parsing terminal commands |
| `src/core/protocol.ts`, `tty.ts` | The messages to and from each worker, and the shared memory that carries typed input |
| `src/core/layout.ts`, `tabs.ts`, `prefs.ts`, `symbols.ts` | Which views are turned on and in which area, the open editor tabs, editor settings and the starting template, and the function or type around the cursor |
| `src/workers/compile.worker.ts` | Runs Clang and loads the toolchain |
| `src/workers/run.worker.ts`, `term.worker.ts`, `wasi.ts` | Run one test case and check its output; run a program in the terminal; what both share |
| `src/workers/stdc++.h` | The stand-in `<bits/stdc++.h>` |
| `src/workers/asan.c` | The AddressSanitizer runtime that `-fsanitize=address` programs link with |
| `src/services/store.ts`, `workspace.ts` | Stores, and the workspace: the page's state and every action on it |
| `src/services/judge.ts`, `compiler.ts` | Runs each case in its own worker and enforces the limits; queues and caches compiles |
| `src/services/shell.ts`, `process.ts` | The contest terminal's commands and line editing, and a running program's input and output |
| `src/services/storage.ts`, `platform.ts`, `download.ts` | Saving in this browser, the system's editor font and modifier key, and downloading the code |
| `src/ui/App.tsx` and the other components | The title bar, the draggable areas (`Workbench`, `Area`), editor tabs and breadcrumbs, the Test cases, Output and Explorer views, the status bar, and the settings and template windows |
| `src/ui/hooks/` | `useStore`, `useEventListener`, `useModal`, `useDismiss`, `useLatest`, `useWindowSize` and `useAddCase` |
| `src/ui/widgets/` | The Monaco editors, their theme and a C++ highlighter that colours code the way VS Code does with the C/C++ extension, and the xterm terminal |
| `src/ui/styles.css` | VS Code's Dark 2026 colours, the editor's Dark+ background and text colours, and every size; the editor and terminal themes read their shared colours from it |
| `scripts/prepare-clang.mjs` | Copies the compiler into `public/clang/` as gzip files and precompiles `<bits/stdc++.h>`; runs before `dev` and `build` |
| `scripts/architecture.test.ts` | Checks the architecture rules above |
| `src/**/*.test.ts` | Tests, each next to the code it tests. `fuzz.test.ts` throws random input at every parser and loader, `stackcheck.test.ts` and `sanitizer.test.ts` compile real programs, and the tests in `src/services/` stand in small fakes for the compiler, the workers and the browser's storage. The React components and the workers are checked only by hand in a browser |
| `public/_headers` | Cloudflare rules: cross-origin isolation for every page, and a year-long cache for the compiler |
| `wrangler.toml` | Cloudflare Pages project name and output folder |
| `.github/workflows/deploy.yml` | Tests and deploys every push to `main` |

## Not supported yet

- Languages other than C++
- Importing problems from Codeforces
- Interactive problems
