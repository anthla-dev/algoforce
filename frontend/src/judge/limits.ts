// The program's shadow stack is reserved inside WebAssembly memory. Like Codeforces' separate
// stack, it is kept outside the memory limit: the link-time cap is limit + stack, and the
// reported memory excludes the stack.
// 64 MB (a quarter of the limit for small limits). Codeforces gives 256 MB; recursion depth in the
// browser is capped by its own call stack long before that, but large local arrays need the room.
export const stackMb = (memoryLimitMb: number) => Math.min(64, Math.max(1, Math.min(memoryLimitMb, 4095) >> 2));
export const maxMemoryBytes = (memoryLimitMb: number) => Math.min(memoryLimitMb + stackMb(memoryLimitMb), 4096) * 1048576;
