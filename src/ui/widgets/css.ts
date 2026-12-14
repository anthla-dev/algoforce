export function cssColor(name: `--${string}`): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) throw new Error(`styles.css does not define ${name}`);
  return value;
}
