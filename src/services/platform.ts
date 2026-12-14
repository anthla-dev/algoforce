const platform = typeof navigator === 'undefined'
  ? ''
  : ((navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '');

const IS_MAC = /mac|iphone|ipad/i.test(platform);
const IS_WINDOWS = /win/i.test(platform);

export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl';

export const MONO_FONT = IS_MAC
  ? "Menlo, Monaco, 'Courier New', monospace"
  : IS_WINDOWS
    ? "Consolas, 'Courier New', monospace"
    : "'Droid Sans Mono', 'monospace', monospace";

export const DEFAULT_FONT_SIZE = IS_MAC ? 12 : 14;

export const lineHeightFor = (fontSize: number) => Math.round(fontSize * (IS_MAC ? 1.5 : 1.35));
