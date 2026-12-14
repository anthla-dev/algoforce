import type { Problem } from '../types';

export const MOUNT = '/algoforce';
export const WORKDIR = '~/algoforce';

const normalize = (text: string) => {
  const t = text.replace(/\r\n/g, '\n');
  return t && !t.endsWith('\n') ? `${t}\n` : t;
};

export function problemFiles(problem: Pick<Problem, 'source' | 'tests'>): [string, string][] {
  const files: [string, string][] = [['main.cpp', problem.source]];
  problem.tests.forEach((t, i) => {
    files.push([`${i + 1}.in`, normalize(t.input)]);
    if (t.expected?.trim()) files.push([`${i + 1}.ans`, normalize(t.expected)]);
  });
  return files;
}

export const manifest = (files: [string, string][]) => files.map(([name]) => `${name}\n`).join('');

export const sizeFile = (cols: number, rows: number) => `${cols} ${rows}\n`;

export const BASHRC = `[ -f /etc/bash.bashrc ] && . /etc/bash.bashrc
[ -f ~/.bashrc ] && . ~/.bashrc

__algoforce_sync() {
  local dir="$HOME/algoforce" name want=" " f
  [ -r ${MOUNT}/.files ] || return 0
  [ -d "$dir" ] || mkdir -p "$dir" 2>/dev/null || return 0
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    want+="$name "
    [ -e "$dir/$name" ] || [ -L "$dir/$name" ] || ln -s "${MOUNT}/$name" "$dir/$name" 2>/dev/null
  done < ${MOUNT}/.files
  for f in "$dir"/main.cpp "$dir"/*.in "$dir"/*.ans; do
    [ -L "$f" ] || continue
    name=\${f##*/}
    [[ $want == *" $name "* ]] || rm -f "$f"
  done
}

__algoforce_size() {
  local cols rows
  { read -r cols rows < ${MOUNT}/.size; } 2>/dev/null || return 0
  [ "$cols $rows" = "\${__algoforce_last_size:-}" ] && return 0
  __algoforce_last_size="$cols $rows"
  stty cols "$cols" rows "$rows" 2>/dev/null
}

PS1='\\[\\e[32m\\]\\u@algoforce\\[\\e[0m\\]:\\[\\e[34m\\]\\w\\[\\e[0m\\]\\$ '
PROMPT_COMMAND="__algoforce_size; __algoforce_sync\${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
__algoforce_sync
cd "$HOME/algoforce" 2>/dev/null
`;
