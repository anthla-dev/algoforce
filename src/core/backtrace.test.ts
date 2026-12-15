import { describe, expect, it } from 'vitest';
import { backtrace } from './backtrace';

const V8_STACK = `Error
    at Object.backtrace (http://localhost/assets/run.worker.js:1:2000)
    at main.wasm.report_access (wasm://wasm/main.wasm-00242906:wasm-function[40]:0x2a10)
    at main.wasm.__asan_report_store4 (wasm://wasm/main.wasm-00242906:wasm-function[41]:0x2b00)
    at main.wasm.touch(int*, int) (wasm://wasm/main.wasm-00242906:wasm-function[12]:0xfc0)
    at main.wasm.std::__2::vector<int, std::__2::allocator<int>>::push_back(int const&) (wasm://wasm/main.wasm-00242906:wasm-function[13]:0x1100)
    at wasm://wasm/main.wasm-00242906:wasm-function[14]:0x1200
    at main.wasm.__original_main (wasm://wasm/main.wasm-00242906:wasm-function[15]:0x25d1)
    at main.wasm._start (wasm://wasm/main.wasm-00242906:wasm-function[11]:0xe0f)
    at WASI.start (http://localhost/assets/run.worker.js:1:252)`;

describe('backtrace', () => {
  it('lists the program’s frames from Chrome, below the sanitizer and down to main', () => {
    expect(backtrace(V8_STACK)).toBe([
      '    #0 0xfc0 in touch(int*, int)',
      '    #1 0x1100 in std::vector<int, std::allocator<int>>::push_back(int const&)',
      '    #2 0x1200 in wasm-function[14]',
      '    #3 0x25d1 in main',
      '',
    ].join('\n'));
  });

  it('starts at the allocator call for a bad free', () => {
    const stack = `Error
    at main.wasm.__wrap_free (wasm://wasm/x:wasm-function[3]:0x30)
    at main.wasm.operator delete(void*) (wasm://wasm/x:wasm-function[4]:0x40)
    at main.wasm.main (wasm://wasm/x:wasm-function[5]:0x50)`;
    expect(backtrace(stack)).toBe('    #0 0x40 in operator delete(void*)\n    #1 0x50 in main\n');
  });

  it('reads Firefox and Safari stacks', () => {
    const firefox = `backtrace@http://localhost/run.worker.js:1:1
__asan_report_load4@wasm://wasm/0a1b2c3d:wasm-function[41]:0x2b00
solve(int)@wasm://wasm/0a1b2c3d:wasm-function[12]:0xabc
__main_argc_argv@wasm://wasm/0a1b2c3d:wasm-function[15]:0xdef
_start@wasm://wasm/0a1b2c3d:wasm-function[11]:0x10`;
    expect(backtrace(firefox)).toBe('    #0 0xabc in solve(int)\n    #1 0xdef in main\n');
    const safari = `backtrace@http://localhost/run.worker.js:1:1
<?>.wasm-function[__asan_report_load4]@[wasm code]
<?>.wasm-function[solve(int)]@[wasm code]
<?>.wasm-function[__original_main]@[wasm code]`;
    expect(backtrace(safari)).toBe('    #0 0x0 in solve(int)\n    #1 0x0 in main\n');
  });

  it('stops after the limit, and gives nothing when there is no WebAssembly frame', () => {
    const recursive = Array.from({ length: 100 }, () => '    at main.wasm.dfs(int) (wasm://wasm/x:wasm-function[9]:0x99)').join('\n');
    expect(backtrace(recursive, 3)).toBe('    #0 0x99 in dfs(int)\n    #1 0x99 in dfs(int)\n    #2 0x99 in dfs(int)\n');
    expect(backtrace('Error\n    at f (file.js:1:1)')).toBe('');
  });
});
