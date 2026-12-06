// wasi-libc's libc++ has no <bits/stdc++.h> (a GCC-only header), so supply a stand-in.
// Threading headers are left out because the WASI toolchain is built without threads.
const HEADERS = `algorithm array bitset cassert cctype cfloat chrono cinttypes climits cmath complex concepts cstdint cstdio
cstdlib cstring ctime deque fstream functional iomanip iostream iterator limits list map memory numeric numbers optional
queue random ranges set sstream stack stdexcept string string_view span tuple type_traits unordered_map unordered_set
utility variant vector bit`.split(/\s+/);

export const STDCXX_H = `#pragma once\n${HEADERS.map((h) => `#include <${h}>`).join('\n')}\n`;
