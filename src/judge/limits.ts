export const stackMb = (memoryLimitMb: number) => Math.min(64, Math.max(1, Math.min(memoryLimitMb, 4095) >> 2));
export const maxMemoryBytes = (memoryLimitMb: number) => Math.min(memoryLimitMb + stackMb(memoryLimitMb), 4096) * 1048576;

export const LIMITS = {
  minTimeMs: 100,
  maxTimeMs: 10_000,
  minMemoryMb: 16,
  maxMemoryMb: 1024,
  maxCases: 20,
  runBudgetMs: 120_000,
};

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
