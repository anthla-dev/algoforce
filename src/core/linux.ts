import { SOURCE, isFileName, type Files } from './files';

export const CHEERPX_URL = 'https://cxrtnc.leaningtech.com/1.5.4/cx.esm.js';
export const DISK_URL = 'wss://disks.webvm.io/debian_bookworm_10122026.ext2';
export const DISK_FALLBACK_URL = DISK_URL.replace(/^wss:/, 'https:');
export const LINUX_HOSTS = ['https://cxrtnc.leaningtech.com', 'https://disks.webvm.io', 'wss://disks.webvm.io'];
export const LINUX_CACHE = 'skeletal-linux';

export const MOUNT = '/skeletal';
export const BASHRC = '@bashrc';
export const LIST = '@list';
export const SIZE = '@size';
const WORKDIR = 'skeletal';

export const HOME = '/home/user';
export const USER_ID = 1000;
export const BASH_ARGS = ['--rcfile', `${MOUNT}/${BASHRC}`, '-i'];
export const ENV = [
  'PATH=/usr/local/bin:/usr/bin:/bin',
  `HOME=${HOME}`,
  'USER=user',
  'LOGNAME=user',
  'SHELL=/bin/bash',
  'TERM=xterm-256color',
  'LANG=C.UTF-8',
];

type LinuxFile = [name: string, text: string];

export function editorFiles(source: string, files: Files): LinuxFile[] {
  const list: LinuxFile[] = [[SOURCE, source]];
  for (const [name, text] of Object.entries(files)) {
    if (name !== SOURCE && isFileName(name) && typeof text === 'string') list.push([name, text]);
  }
  return list;
}

export const versioned = (name: string, version: number) => `${name}@${version}`;

export const fileList = (entries: string[]) => entries.map((entry) => `${entry}\n`).join('');

export const sizeLine = (cols: number, rows: number) => `${Math.floor(cols)} ${Math.floor(rows)}\n`;

export const bashrc = (mount = MOUNT) => `[ -f /etc/bash.bashrc ] && . /etc/bash.bashrc
[ -f ~/.bashrc ] && . ~/.bashrc

__skeletal_list=0
__skeletal_sized=0

__skeletal_latest() {
  local n=$2 step=1 top mid
  while [ -e "${mount}/$1@$((n + step))" ]; do
    n=$((n + step))
    step=$((step * 2))
  done
  top=$((n + step))
  while [ $((top - n)) -gt 1 ]; do
    mid=$(((n + top) / 2))
    if [ -e "${mount}/$1@$mid" ]; then n=$mid; else top=$mid; fi
  done
  __skeletal_at=$n
}

__skeletal_sync() {
  local dir="$HOME/${WORKDIR}" entry name link target nl=$'\\n' want=$'\\n'
  __skeletal_latest ${LIST} "$__skeletal_list"
  __skeletal_list=$__skeletal_at
  [ "$__skeletal_list" -gt 0 ] || return 0
  [ -d "$dir" ] || mkdir -p -- "$dir" 2>/dev/null || return 0
  while IFS= read -r entry; do
    name=\${entry%@*}
    [ -n "$name" ] && [ "$name" != "$entry" ] || continue
    [[ $entry == */* ]] && continue
    want+="$entry$nl"
    [ -e "$dir/$name" ] || [ -L "$dir/$name" ] || ln -s -- "${mount}/$entry" "$dir/$name" 2>/dev/null
  done < "${mount}/${LIST}@$__skeletal_list"
  for link in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
    [ -L "$link" ] || continue
    target=$(readlink -- "$link")
    [[ $target == "${mount}/"* ]] || continue
    name=\${link##*/}
    if [[ $want == *"$nl$name@"* ]]; then
      entry=\${want#*"$nl$name@"}
      entry="${mount}/$name@\${entry%%"$nl"*}"
      [ "$target" = "$entry" ] || ln -sfn -- "$entry" "$link" 2>/dev/null
    else
      rm -f -- "$link"
    fi
  done
}

__skeletal_size() {
  local cols rows
  __skeletal_latest ${SIZE} "$__skeletal_sized"
  [ "$__skeletal_at" -gt "$__skeletal_sized" ] || return 0
  __skeletal_sized=$__skeletal_at
  { read -r cols rows < "${mount}/${SIZE}@$__skeletal_sized"; } 2>/dev/null || return 0
  stty cols "$cols" rows "$rows" 2>/dev/null
}

__skeletal_before() {
  [ -e "${mount}/${SIZE}@$((__skeletal_sized + 1))" ] && __skeletal_size
  [ -e "${mount}/${LIST}@$((__skeletal_list + 1))" ] && __skeletal_sync
  : "$1"
}

PS1='\\[\\e[32m\\]\\u@skeletal\\[\\e[0m\\]:\\[\\e[34m\\]\\w\\[\\e[0m\\]\\$ '
PROMPT_COMMAND="__skeletal_size; __skeletal_sync\${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
trap '__skeletal_before "$_"' DEBUG
__skeletal_sync
cd -- "$HOME/${WORKDIR}" 2>/dev/null
`;
