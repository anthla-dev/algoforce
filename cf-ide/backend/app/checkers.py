"""Output comparison modes.

tokens     whitespace-separated tokens must match (behaves like testlib's wcmp)
tokens_ci  same, case-insensitive (YES/yes problems)
float      tokens; numeric tokens may differ by absolute OR relative error <= eps
lines      line by line, ignoring trailing spaces and trailing blank lines
exact      byte-for-byte after normalising CRLF to LF
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

MODES = ("tokens", "tokens_ci", "float", "lines", "exact")

_TOKEN = re.compile(rb"\S+")
_NUMBER = re.compile(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?")


@dataclass
class CheckResult:
    ok: bool
    message: str
    expected_line: int | None = None  # 0-based line of the first mismatch, for the diff view
    actual_line: int | None = None


def normalize(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def _short(s: str, n: int = 60) -> str:
    return s if len(s) <= n else s[: n - 1] + "…"


def _tokens(text: str):
    """Yield (token, line_index) without building a list of all lines."""
    data = text.encode("utf-8", "surrogateescape")
    line = 0
    pos = 0
    for m in _TOKEN.finditer(data):
        line += data.count(b"\n", pos, m.start())
        pos = m.start()
        yield m.group().decode("utf-8", "replace"), line


def _same_number(exp: str, act: str, eps: float) -> tuple[bool, float]:
    e, a = float(exp), float(act)
    if math.isnan(e) or math.isnan(a):
        return math.isnan(e) and math.isnan(a), math.nan
    if math.isinf(e) or math.isinf(a):
        return e == a, math.inf
    diff = abs(a - e)
    # absolute or relative error; tiny constant absorbs rounding in the parse
    return diff <= eps + 1e-15 or diff <= eps * abs(e) + 1e-15, diff


def _check_tokens(expected: str, actual: str, mode: str, eps: float) -> CheckResult:
    exp_it, act_it = _tokens(expected), _tokens(actual)
    count = 0
    while True:
        e = next(exp_it, None)
        a = next(act_it, None)
        if e is None and a is None:
            return CheckResult(True, f"{count} token{'s' if count != 1 else ''} match")
        count += 1
        if e is None:
            return CheckResult(False, f"extra output: expected {count - 1} tokens, "
                                      f"found more (next: '{_short(a[0])}')", None, a[1])
        if a is None:
            return CheckResult(False, f"output ended early: expected token {count} "
                                      f"'{_short(e[0])}'", e[1], None)
        et, at = e[0], a[0]
        if mode == "tokens_ci":
            same = et.casefold() == at.casefold()
        elif mode == "float" and _NUMBER.fullmatch(et) and _NUMBER.fullmatch(at):
            same, diff = _same_number(et, at, eps)
            if not same:
                return CheckResult(False, f"{_ordinal(count)} number differs: expected {_short(et)}, "
                                          f"found {_short(at)} (error {diff:.3g} > {eps:g})", e[1], a[1])
        else:
            same = et == at
        if not same:
            return CheckResult(False, f"{_ordinal(count)} token differs: expected '{_short(et)}', "
                                      f"found '{_short(at)}'", e[1], a[1])


def _check_lines(expected: str, actual: str, strip: bool) -> CheckResult:
    el = expected.split("\n")
    al = actual.split("\n")
    if strip:
        el = [x.rstrip() for x in el]
        al = [x.rstrip() for x in al]
        while el and el[-1] == "":
            el.pop()
        while al and al[-1] == "":
            al.pop()
    for i, (e, a) in enumerate(zip(el, al)):
        if e != a:
            hint = " (whitespace differs)" if e.split() == a.split() else ""
            return CheckResult(False, f"line {i + 1} differs{hint}: expected '{_short(e)}', "
                                      f"found '{_short(a)}'", i, i)
    if len(el) != len(al):
        i = min(len(el), len(al))
        return CheckResult(False, f"expected {len(el)} lines, found {len(al)}", i, i)
    return CheckResult(True, f"{len(el)} line{'s' if len(el) != 1 else ''} match")


def check(mode: str, expected: str, actual: str, eps: float = 1e-6) -> CheckResult:
    expected, actual = normalize(expected), normalize(actual)
    if mode in ("tokens", "tokens_ci", "float"):
        return _check_tokens(expected, actual, mode, eps)
    if mode == "lines":
        return _check_lines(expected, actual, strip=True)
    if mode == "exact":
        if expected == actual:
            return CheckResult(True, "outputs are identical")
        # Texts differ, so a line-by-line comparison without stripping must find it.
        return _check_lines(expected, actual, strip=False)
    raise ValueError(f"unknown checker mode: {mode}")
