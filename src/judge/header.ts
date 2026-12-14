const HEADERS = `algorithm array bitset cassert cctype cfloat chrono cinttypes climits cmath complex concepts cstdint cstdio
cstdlib cstring ctime deque fstream functional iomanip iostream iterator limits list map memory numeric numbers optional
queue random ranges set sstream stack stdexcept string string_view span tuple type_traits unordered_map unordered_set
utility variant vector bit charconv compare format source_location`.split(/\s+/);

const CXX23_HEADERS = ['expected', 'flat_map', 'flat_set', 'mdspan', 'print'];

const includes = (headers: string[]) => headers.map((h) => `#include <${h}>`).join('\n');

export const STDCXX_H = `#pragma once\n${includes(HEADERS)}\n#if __cplusplus > 202002L\n${includes(CXX23_HEADERS)}\n#endif\n`;
