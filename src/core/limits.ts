export const KB = 1024;
export const MB = 1024 * KB;

export const LIMITS = {
  minTimeMs: 100,
  maxTimeMs: 10_000,
  minMemoryMb: 16,
  maxMemoryMb: 1024,
  maxCases: 20,
  caseChars: 8 * MB,
  maxFiles: 50,
  fileChars: 4 * MB,
  totalFileChars: 32 * MB,
  nameChars: 500,
  downloadNameChars: 100,
  templateChars: 64 * KB,
  commandChars: 16 * KB,
  outputBytes: 64 * MB,
  shownStdoutChars: 64 * KB,
  shownStderrChars: 16 * KB,
  terminalChars: 2 * MB,
  runBudgetMs: 120_000,
  timeAllowance: 2,
  graceMs: 500,
  maxStackMb: 64,
} as const;

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const stackMb = (memoryLimitMb: number) => Math.min(LIMITS.maxStackMb, Math.max(1, Math.min(memoryLimitMb, 4095) >> 2));

export const maxMemoryBytes = (memoryLimitMb: number) => Math.min(memoryLimitMb + stackMb(memoryLimitMb), 4096) * MB;

export const programMemoryKb = (memoryBytes: number, memoryLimitMb: number) =>
  Math.max(0, Math.floor(memoryBytes / KB) - stackMb(memoryLimitMb) * 1024);

export const judgedTimeMs = (timeLimitMs: number) => Math.round(timeLimitMs * LIMITS.timeAllowance);

export const killAfterMs = (timeLimitMs: number) => judgedTimeMs(timeLimitMs) + LIMITS.graceMs;
