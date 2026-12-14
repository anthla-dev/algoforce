import * as monaco from 'monaco-editor';
import { conf, language } from 'monaco-editor/languages/definitions/cpp/cpp.js';
import { cssColor } from './css';

export const EDITOR_THEME = 'algoforce-dark-2026';
export const CPP = 'algoforce-cpp';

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
  'll', 'ull', 'ld', 'pii', 'pll', 'vi', 'vll', 'vvi', 'vpii', 'i64', 'u64', 'i128', 'u128'];

const STD_FUNCTIONS = ['endl', 'flush'];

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
  const editor = cssColor('--editor');
  const editorFg = cssColor('--editor-fg');
  const widget = cssColor('--widget');
  const border = cssColor('--border');
  const fg = cssColor('--fg');
  const focus = cssColor('--focus');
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
      'editor.background': editor,
      'editor.foreground': editorFg,
      'editorGutter.background': editor,
      'editorLineNumber.foreground': cssColor('--line-number'),
      'editorLineNumber.activeForeground': editorFg,
      'editor.lineHighlightBackground': cssColor('--line'),
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': cssColor('--selection'),
      'editor.inactiveSelectionBackground': '#27678260',
      'editor.selectionHighlightBackground': '#27678260',
      'editor.wordHighlightBackground': '#27678250',
      'editor.findMatchHighlightBackground': '#27678280',
      'editorCursor.foreground': editorFg,
      'editorIndentGuide.background1': '#8384854D',
      'editorIndentGuide.activeBackground1': '#838485',
      'editorWhitespace.foreground': '#8C8C8C4D',
      'editorBracketHighlight.foreground1': '#FFD700',
      'editorBracketHighlight.foreground2': '#DA70D6',
      'editorBracketHighlight.foreground3': '#179FFF',
      'editorBracketMatch.background': '#3994BC55',
      'editorBracketMatch.border': border,
      'editorOverviewRuler.border': border,
      'editorError.foreground': '#F14C4C',
      'editorWarning.foreground': '#CCA700',
      'editorStickyScroll.background': editor,
      'editorStickyScrollHover.background': widget,
      'editorStickyScroll.border': border,
      'editorWidget.background': widget,
      'editorWidget.border': border,
      'editorSuggestWidget.background': widget,
      'editorSuggestWidget.border': border,
      'editorSuggestWidget.selectedBackground': '#FFFFFF26',
      'editorSuggestWidget.highlightForeground': fg,
      'editorSuggestWidget.focusHighlightForeground': fg,
      'editorHoverWidget.background': widget,
      'editorHoverWidget.border': border,
      'list.hoverBackground': cssColor('--hover'),
      'list.activeSelectionBackground': cssColor('--active'),
      'list.activeSelectionForeground': cssColor('--fg-active'),
      'list.inactiveSelectionBackground': '#2C2D2E',
      'list.highlightForeground': cssColor('--link'),
      'list.focusOutline': focus,
      'input.background': cssColor('--window'),
      'input.border': cssColor('--input-border'),
      'input.placeholderForeground': '#555555',
      focusBorder: focus,
      'scrollbar.shadow': '#00000000',
      'widget.shadow': '#00000000',
      'scrollbarSlider.background': cssColor('--scrollbar'),
      'scrollbarSlider.hoverBackground': cssColor('--scrollbar-hover'),
      'scrollbarSlider.activeBackground': cssColor('--scrollbar-active'),
    },
  });
}
