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

export const fileList = (files: LinuxFile[]) => files.map(([name]) => `${name}\n`).join('');

export const sizeLine = (cols: number, rows: number) => `${Math.floor(cols)} ${Math.floor(rows)}\n`;

export const bashrc = (mount = MOUNT) => `[ -f /etc/bash.bashrc ] && . /etc/bash.bashrc
[ -f ~/.bashrc ] && . ~/.bashrc

__skeletal_sync() {
  local dir="$HOME/${WORKDIR}" name want=$'\\n'
  [ -r "${mount}/${LIST}" ] || return 0
  [ -d "$dir" ] || mkdir -p -- "$dir" 2>/dev/null || return 0
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    [[ $name == */* ]] && continue
    want+="$name"$'\\n'
    [ -e "$dir/$name" ] || [ -L "$dir/$name" ] || ln -s -- "${mount}/$name" "$dir/$name" 2>/dev/null
  done < "${mount}/${LIST}"
  for name in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
    [ -L "$name" ] || continue
    [[ $want == *$'\\n'"\${name##*/}"$'\\n'* ]] && continue
    [[ $(readlink -- "$name") == "${mount}/"* ]] && rm -f -- "$name"
  done
}

__skeletal_size() {
  local cols rows
  { read -r cols rows < "${mount}/${SIZE}"; } 2>/dev/null || return 0
  [ "$cols $rows" = "\${__skeletal_last_size:-}" ] && return 0
  __skeletal_last_size="$cols $rows"
  stty cols "$cols" rows "$rows" 2>/dev/null
}

PS1='\\[\\e[32m\\]\\u@skeletal\\[\\e[0m\\]:\\[\\e[34m\\]\\w\\[\\e[0m\\]\\$ '
PROMPT_COMMAND="__skeletal_size; __skeletal_sync\${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
__skeletal_sync
cd -- "$HOME/${WORKDIR}" 2>/dev/null
`;
