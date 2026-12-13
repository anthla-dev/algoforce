export const stackMb = (memoryLimitMb: number) => Math.min(64, Math.max(1, Math.min(memoryLimitMb, 4095) >> 2));
export const maxMemoryBytes = (memoryLimitMb: number) => Math.min(memoryLimitMb + stackMb(memoryLimitMb), 4096) * 1048576;
