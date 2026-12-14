// VS Code's codicons, drawn with the codicon font that ships with Monaco.
const GLYPHS = {
  add: 0xea60,
  beaker: 0xea79,
  check: 0xeab2,
  'chevron-down': 0xeab4,
  'chevron-left': 0xeab5,
  'chevron-right': 0xeab6,
  'chevron-up': 0xeab7,
  'circle-slash': 0xeabd,
  close: 0xea76,
  'clear-all': 0xeabf,
  'debug-stop': 0xead7,
  'desktop-download': 0xea78,
  edit: 0xea73,
  error: 0xea87,
  file: 0xea7b,
  files: 0xeaf0,
  gear: 0xeaf8,
  loading: 0xeb19,
  'new-file': 0xea7f,
  output: 0xeb9d,
  pass: 0xeba4,
  play: 0xeb2c,
  'run-all': 0xeb9e,
  'symbol-method': 0xea8c,
  terminal: 0xea85,
  trash: 0xea81,
  warning: 0xea6c,
} as const;

export type IconName = keyof typeof GLYPHS;

export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return (
    <span className={`ci ci-${name} ${className}`.trim()} aria-hidden="true">
      {String.fromCodePoint(GLYPHS[name])}
    </span>
  );
}

/** The C++ file icon from VS Code's default Seti file icon theme: a heavy C with two plus signs. */
export function CppIcon() {
  return (
    <svg className="file-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M10.36 5.09A3.25 3.25 0 1 0 10.36 10.41" fill="none" stroke="#519ABA" strokeWidth="3" />
      <path d="M10 5.2h1v1.3h1.3v1h-1.3v1.3h-1v-1.3H8.7v-1H10z M13.5 6h1.1v1.4H16v1.1h-1.4v1.4h-1.1V8.5h-1.4V7.4h1.4z" fill="#519ABA" />
    </svg>
  );
}
