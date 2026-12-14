export const MAX_FILE_CHARS = 4 * 1024 * 1024;
export const MAX_FILES = 50;
export const MAX_TOTAL_FILE_CHARS = 32 * 1024 * 1024;
export const MAX_CASE_CHARS = 8 * 1024 * 1024;

export function fileRoom(files: Record<string, string>, name: string): number {
  let others = 0;
  for (const [n, text] of Object.entries(files)) if (n !== name) others += text.length;
  return Math.max(0, Math.min(MAX_FILE_CHARS, MAX_TOTAL_FILE_CHARS - others));
}
