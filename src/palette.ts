// VS Code's "Dark 2026" theme (its default dark theme), as it looks in VS Code 1.150 with the modern UI.
export const DARK_2026 = {
  editor: '#121314',
  window: '#191A1B',
  widget: '#202122',
  lineHighlight: '#242526',
  border: '#2A2B2C',
  inputBorder: '#333536',
  foreground: '#BFBFBF',
  editorForeground: '#BBBEBF',
  muted: '#8C8C8C',
  lineNumber: '#858889',
  accent: '#3994BC',
  focus: '#3994BCB3',
  selection: '#276782DD',
  cursor: '#BBBEBF',
  scrollbar: '#A8A9AA85',
  scrollbarHover: '#A8A9AA90',
  scrollbarActive: '#A8A9AA9C',
};

// The editor and terminal font VS Code uses when editor.fontFamily is left at its default.
const platform = typeof navigator === 'undefined' ? '' : ((navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '');
export const IS_MAC = /mac/i.test(platform);
const IS_WINDOWS = /win/i.test(platform);

export const MONO_FONT = IS_MAC
  ? "Menlo, Monaco, 'Courier New', monospace"
  : IS_WINDOWS
    ? "Consolas, 'Courier New', monospace"
    : "'Droid Sans Mono', 'monospace', monospace";

export const DEFAULT_FONT_SIZE = IS_MAC ? 12 : 14;

// VS Code derives the line height from the font size when editor.lineHeight is 0.
export const lineHeightFor = (fontSize: number) => Math.round(fontSize * (IS_MAC ? 1.5 : 1.35));

export const TERMINAL_THEME = {
  background: DARK_2026.window,
  foreground: '#CCCCCC',
  cursor: DARK_2026.foreground,
  cursorAccent: DARK_2026.window,
  selectionBackground: '#3994BC33',
  scrollbarSliderBackground: DARK_2026.scrollbar,
  scrollbarSliderHoverBackground: DARK_2026.scrollbarHover,
  scrollbarSliderActiveBackground: DARK_2026.scrollbarActive,
  black: '#000000',
  red: '#CD3131',
  green: '#0DBC79',
  yellow: '#E5E510',
  blue: '#2472C8',
  magenta: '#BC3FBC',
  cyan: '#11A8CD',
  white: '#E5E5E5',
  brightBlack: '#666666',
  brightRed: '#F14C4C',
  brightGreen: '#23D18B',
  brightYellow: '#F5F543',
  brightBlue: '#3B8EEA',
  brightMagenta: '#D670D6',
  brightCyan: '#29B8DB',
  brightWhite: '#E5E5E5',
};
