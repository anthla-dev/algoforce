import * as monaco from 'monaco-editor';
import { conf, language } from 'monaco-editor/languages/definitions/cpp/cpp.js';
import { DARK_2026 as C } from './palette';

export const EDITOR_THEME = 'algoforce-dark-2026';
export const CPP = 'algoforce-cpp';

// Colours VS Code 1.150 shows for C++ with the Dark 2026 theme and the C/C++ extension's semantic highlighting.
const COLOR = {
  control: 'C586C0',
  storage: 'FF7B72',
  constant: '569CD6',
  self: '79C0FF',
  type: '4EC9B0',
  func: 'D2A8FF',
  variable: 'C9D1D9',
  string: 'A5D6FF',
  escape: 'D7BA7D',
  number: 'B5CEA8',
  comment: '8B949E',
  operator: 'D4D4D4',
  plain: 'BBBEBF',
};

// Scopes that Dark 2026 inherits from Dark+ and Dark (Visual Studio): these win over its own salmon "keyword".
const CONTROL = ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto',
  'try', 'catch', 'throw', 'co_await', 'co_return', 'co_yield', 'using', 'new', 'delete', 'operator'];
const BLUE = ['true', 'false', 'nullptr', 'NULL', 'const', 'static', 'inline', 'constexpr', 'consteval', 'constinit', 'virtual',
  'extern', 'mutable', 'volatile', 'thread_local', 'explicit', 'friend', 'register', 'noexcept', 'sizeof', 'alignof', 'alignas',
  'typeid', 'decltype', 'static_cast', 'dynamic_cast', 'const_cast', 'reinterpret_cast'];

const STD_TYPES = ['std', 'vector', 'string', 'string_view', 'map', 'set', 'multiset', 'multimap', 'unordered_map', 'unordered_set',
  'pair', 'tuple', 'array', 'deque', 'queue', 'priority_queue', 'stack', 'list', 'bitset', 'optional', 'variant', 'span',
  'function', 'greater', 'less', 'numeric_limits', 'ios', 'ios_base', 'istream', 'ostream', 'stringstream', 'istringstream',
  'ostringstream', 'size_t', 'ptrdiff_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t',
  '__int128', 'mt19937', 'mt19937_64', 'chrono', 'ranges', 'views',
  // Aliases that competitive programmers define at the top of nearly every file.
  'll', 'ull', 'ld', 'pii', 'pll', 'vi', 'vll', 'vvi', 'vpii', 'i64', 'u64', 'i128', 'u128'];

// Names the C/C++ extension colours as functions even without a call, like std::endl.
const STD_FUNCTIONS = ['endl', 'flush'];

// Variables whose << and >> are overloaded stream operators, which the C/C++ extension colours as functions.
const STREAMS = ['cin', 'cout', 'cerr', 'clog', 'wcin', 'wcout', 'os', 'is', 'ss', 'iss', 'oss', 'fin', 'fout'];

const IDENTIFIER = '[a-zA-Z_]\\w*';
type Rule = monaco.languages.IMonarchLanguageRule;

function vscodeLike(lang: typeof language): typeof language {
  const identifierCases = { '@keywords': { token: 'keyword.$0' }, '@stdTypes': 'type', '@stdFunctions': 'function', '@default': 'identifier' };
  const root = lang.tokenizer.root.flatMap((rule): Rule[] => {
    const regex = Array.isArray(rule) ? rule[0] : null;
    const source = regex instanceof RegExp ? regex.source : regex;
    if (source !== IDENTIFIER) return [rule];
    return [
      [/(struct|class|union|enum|typename)(\s+)(?!class\b|struct\b)([a-zA-Z_]\w*)/, ['keyword', '', 'type']],
      [/[a-zA-Z_]\w*(?=\s*\()/, { cases: { '@keywords': { token: 'keyword.$0' }, '@stdTypes': 'type', '@default': 'function' } }],
      [/[a-zA-Z_]\w*/, { cases: { '@streams': { token: 'identifier', next: '@stream' }, ...identifierCases } }],
    ];
  });
  const at = root.findIndex((rule) => Array.isArray(rule) && rule[0] instanceof RegExp && rule[0].source.includes('include'));
  root.splice(at, 0, [/^(\s*#\s*define)(\s+)([a-zA-Z_]\w*)/, ['keyword.directive', '', 'macro']]);
  const operators = root.findIndex((rule) => Array.isArray(rule) && rule[1] === '@brackets');
  root.splice(operators, 0, [/<<=?|>>=?/, 'operator']);
  // VS Code leaves ; , and . in the plain text colour, unlike operators such as == and %.
  const punctuation = root.findIndex((rule) => Array.isArray(rule) && rule[0] instanceof RegExp && rule[0].source === '[;,.]');
  if (punctuation >= 0) root[punctuation] = [/[;,.]/, 'delimiter.punctuation'];
  return {
    ...lang,
    stdTypes: STD_TYPES,
    stdFunctions: STD_FUNCTIONS,
    streams: STREAMS,
    tokenizer: {
      ...lang.tokenizer,
      root,
      stream: [
        [/[;{}]/, { token: '@rematch', next: '@pop' }],
        [/<<=?|>>=?/, 'operator.stream'],
        { include: '@root' },
      ],
    },
  };
}

export function registerTheme() {
  monaco.languages.register({ id: CPP, aliases: ['C++'] });
  monaco.languages.setLanguageConfiguration(CPP, conf);
  monaco.languages.setMonarchTokensProvider(CPP, vscodeLike(language));

  monaco.editor.defineTheme(EDITOR_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: COLOR.plain },
      { token: 'comment', foreground: COLOR.comment },
      { token: 'keyword', foreground: COLOR.storage },
      ...CONTROL.map((k) => ({ token: `keyword.${k}`, foreground: COLOR.control })),
      ...BLUE.map((k) => ({ token: `keyword.${k}`, foreground: COLOR.constant })),
      { token: 'keyword.this', foreground: COLOR.self },
      { token: 'keyword.directive', foreground: COLOR.control },
      { token: 'keyword.directive.include.begin', foreground: COLOR.string },
      { token: 'keyword.directive.include.end', foreground: COLOR.string },
      { token: 'string', foreground: COLOR.string },
      { token: 'string.escape', foreground: COLOR.escape },
      { token: 'number', foreground: COLOR.number },
      { token: 'identifier', foreground: COLOR.variable },
      { token: 'function', foreground: COLOR.func },
      { token: 'macro', foreground: COLOR.constant },
      { token: 'type', foreground: COLOR.type },
      { token: 'delimiter', foreground: COLOR.operator },
      { token: 'delimiter.angle', foreground: COLOR.plain },
      { token: 'delimiter.punctuation', foreground: COLOR.plain },
      { token: 'delimiter.curly', foreground: COLOR.plain },
      { token: 'delimiter.parenthesis', foreground: COLOR.plain },
      { token: 'delimiter.square', foreground: COLOR.plain },
      { token: 'operator', foreground: COLOR.operator },
      { token: 'operator.stream', foreground: COLOR.func },
      { token: 'annotation', foreground: COLOR.func },
    ],
    colors: {
      'editor.background': C.editor,
      'editor.foreground': C.editorForeground,
      'editorGutter.background': C.editor,
      'editorLineNumber.foreground': C.lineNumber,
      'editorLineNumber.activeForeground': C.editorForeground,
      'editor.lineHighlightBackground': C.lineHighlight,
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': C.selection,
      'editor.inactiveSelectionBackground': '#27678260',
      'editor.selectionHighlightBackground': '#27678260',
      'editor.wordHighlightBackground': '#27678250',
      'editor.findMatchHighlightBackground': '#27678280',
      'editorCursor.foreground': C.cursor,
      'editorIndentGuide.background1': '#8384854D',
      'editorIndentGuide.activeBackground1': '#838485',
      'editorWhitespace.foreground': '#8C8C8C4D',
      'editorBracketHighlight.foreground1': '#FFD700',
      'editorBracketHighlight.foreground2': '#DA70D6',
      'editorBracketHighlight.foreground3': '#179FFF',
      'editorBracketMatch.background': '#3994BC55',
      'editorBracketMatch.border': C.border,
      'editorOverviewRuler.border': C.border,
      'editorError.foreground': '#F14C4C',
      'editorWarning.foreground': '#CCA700',
      'editorStickyScroll.background': C.editor,
      'editorStickyScrollHover.background': C.widget,
      'editorStickyScroll.border': C.border,
      'editorWidget.background': C.widget,
      'editorWidget.border': C.border,
      'editorSuggestWidget.background': C.widget,
      'editorSuggestWidget.border': C.border,
      'editorSuggestWidget.selectedBackground': '#FFFFFF26',
      'editorSuggestWidget.highlightForeground': C.foreground,
      'editorSuggestWidget.focusHighlightForeground': C.foreground,
      'editorHoverWidget.background': C.widget,
      'editorHoverWidget.border': C.border,
      'list.hoverBackground': '#FFFFFF14',
      'list.activeSelectionBackground': '#FFFFFF22',
      'list.activeSelectionForeground': '#EDEDED',
      'list.inactiveSelectionBackground': '#2C2D2E',
      'list.highlightForeground': '#48A0C7',
      'list.focusOutline': C.focus,
      'input.background': C.window,
      'input.border': C.inputBorder,
      'input.placeholderForeground': '#555555',
      focusBorder: C.focus,
      'scrollbar.shadow': '#00000000',
      'widget.shadow': '#00000000',
      'scrollbarSlider.background': C.scrollbar,
      'scrollbarSlider.hoverBackground': C.scrollbarHover,
      'scrollbarSlider.activeBackground': C.scrollbarActive,
    },
  });
}
