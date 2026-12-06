// The program's shadow stack is reserved inside WebAssembly memory. Like Codeforces' separate
// stack, it is kept outside the memory limit: the link-time cap is limit + stack, and the
// reported memory excludes the stack.
export const stackMb = (memoryLimitMb: number) => Math.min(16, Math.max(1, Math.min(memoryLimitMb, 4095) >> 2));
export const maxMemoryBytes = (memoryLimitMb: number) => Math.min(memoryLimitMb + stackMb(memoryLimitMb), 4096) * 1048576;
