import * as monaco from 'monaco-editor';
import { conf, language } from 'monaco-editor/languages/definitions/cpp/cpp.js';
import { DARK_MODERN as C } from './palette';

export const EDITOR_THEME = 'algoforce-dark-modern';
export const CPP = 'algoforce-cpp';

const CONTROL = ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto',
  'try', 'catch', 'throw', 'co_await', 'co_return', 'co_yield'];

const STD_TYPES = ['std', 'vector', 'string', 'string_view', 'map', 'set', 'multiset', 'multimap', 'unordered_map', 'unordered_set',
  'pair', 'tuple', 'array', 'deque', 'queue', 'priority_queue', 'stack', 'list', 'bitset', 'optional', 'variant', 'span',
  'function', 'greater', 'less', 'numeric_limits', 'ios', 'istream', 'ostream', 'size_t', 'ptrdiff_t',
  'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', '__int128'];

const IDENTIFIER = '[a-zA-Z_]\\w*';

function withFunctionsAndTypes(lang: typeof language): typeof language {
  const root = lang.tokenizer.root.flatMap((rule) => {
    const regex = Array.isArray(rule) ? rule[0] : null;
    const source = regex instanceof RegExp ? regex.source : regex;
    if (source !== IDENTIFIER) return [rule];
    return [
      [/[a-zA-Z_]\w*(?=\s*\()/, { cases: { '@keywords': { token: 'keyword.$0' }, '@stdTypes': 'type', '@default': 'function' } }],
      [/[a-zA-Z_]\w*/, { cases: { '@keywords': { token: 'keyword.$0' }, '@stdTypes': 'type', '@default': 'identifier' } }],
    ] as monaco.languages.IMonarchLanguageRule[];
  });
  return { ...lang, stdTypes: STD_TYPES, tokenizer: { ...lang.tokenizer, root } };
}

export function registerTheme() {
  monaco.languages.register({ id: CPP, aliases: ['C++'] });
  monaco.languages.setLanguageConfiguration(CPP, conf);
  monaco.languages.setMonarchTokensProvider(CPP, withFunctionsAndTypes(language));

  monaco.editor.defineTheme(EDITOR_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: 'CCCCCC' },
      { token: 'comment', foreground: '6A9955' },
      { token: 'keyword', foreground: '569CD6' },
      ...CONTROL.map((k) => ({ token: `keyword.${k}`, foreground: 'C586C0' })),
      { token: 'keyword.directive', foreground: 'C586C0' },
      { token: 'keyword.directive.include.begin', foreground: 'CE9178' },
      { token: 'keyword.directive.include.end', foreground: 'CE9178' },
      { token: 'string', foreground: 'CE9178' },
      { token: 'string.escape', foreground: 'D7BA7D' },
      { token: 'number', foreground: 'B5CEA8' },
      { token: 'identifier', foreground: '9CDCFE' },
      { token: 'function', foreground: 'DCDCAA' },
      { token: 'type', foreground: '4EC9B0' },
      { token: 'delimiter', foreground: 'CCCCCC' },
      { token: 'annotation', foreground: 'DCDCAA' },
    ],
    colors: {
      'editor.background': C.editor,
      'editor.foreground': C.foreground,
      'editorGutter.background': C.editor,
      'editorLineNumber.foreground': C.faint,
      'editorLineNumber.activeForeground': C.foreground,
      'editor.lineHighlightBackground': '#00000000',
      'editor.lineHighlightBorder': '#282828',
      'editor.selectionBackground': C.selection,
      'editor.inactiveSelectionBackground': '#3A3D41',
      'editor.selectionHighlightBackground': '#ADD6FF26',
      'editorCursor.foreground': C.cursor,
      'editorIndentGuide.background1': '#404040',
      'editorIndentGuide.activeBackground1': '#707070',
      'editorWhitespace.foreground': '#E3E4E229',
      'editorBracketHighlight.foreground1': '#FFD700',
      'editorBracketHighlight.foreground2': '#DA70D6',
      'editorBracketHighlight.foreground3': '#179FFF',
      'editorBracketMatch.background': '#0064001A',
      'editorBracketMatch.border': '#888888',
      'editorError.foreground': '#F14C4C',
      'editorWarning.foreground': '#CCA700',
      'editorWidget.background': C.widget,
      'editorWidget.border': C.widgetBorder,
      'editorSuggestWidget.background': C.widget,
      'editorSuggestWidget.border': C.widgetBorder,
      'editorSuggestWidget.selectedBackground': '#04395E',
      'editorSuggestWidget.highlightForeground': '#2AAAFF',
      'editorSuggestWidget.focusHighlightForeground': '#2AAAFF',
      'editorHoverWidget.background': C.widget,
      'editorHoverWidget.border': C.widgetBorder,
      'list.hoverBackground': '#2A2D2E',
      'list.activeSelectionBackground': '#04395E',
      'list.highlightForeground': '#2AAAFF',
      'input.background': C.input,
      'input.border': C.inputBorder,
      focusBorder: C.accent,
      'scrollbar.shadow': '#00000000',
      'widget.shadow': '#00000000',
      'scrollbarSlider.background': '#79797966',
      'scrollbarSlider.hoverBackground': '#646464B3',
      'scrollbarSlider.activeBackground': '#BFBFBF66',
    },
  });
}
