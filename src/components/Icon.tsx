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
  'clear-all': 0xeabf,
  'debug-stop': 0xead7,
  'desktop-download': 0xea78,
  error: 0xea87,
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

/** The C++ file icon from VS Code's default Seti file icon theme. */
export function CppIcon() {
  return (
    <svg className="file-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M10.6 5.2A4 4 0 1 0 10.6 10.8" fill="none" stroke="#519ABA" strokeWidth="2.2" />
      <path d="M8.2 7.1h1.6V5.5h1.2v1.6h1.6v1.2H11v1.6H9.8V8.3H8.2z" fill="#519ABA" />
    </svg>
  );
}
