"""Side-by-side diff window around the first mismatch.

The checker decides the verdict; this only builds what the browser shows. Rows are
aligned by offset from the mismatch line in each output, so the cost is
O(window) rather than a full O(N*M) line diff of possibly huge outputs.
"""

from __future__ import annotations

from .checkers import normalize


def _clip(s: str, n: int) -> str:
    return s if len(s) <= n else s[: n - 1] + "…"


def diff_window(expected: str, actual: str, exp_line: int | None, act_line: int | None,
                context: int = 6, max_len: int = 240) -> dict:
    el = normalize(expected).split("\n")
    al = normalize(actual).split("\n")
    if el and el[-1] == "":
        el.pop()
    if al and al[-1] == "":
        al.pop()
    e0 = exp_line if exp_line is not None else (act_line if act_line is not None else 0)
    a0 = act_line if act_line is not None else e0

    rows = []
    for k in range(-context, context + 1):
        ei, ai = e0 + k, a0 + k
        if ei < 0 and ai < 0:
            continue
        e = el[ei] if 0 <= ei < len(el) else None
        a = al[ai] if 0 <= ai < len(al) else None
        if e is None and a is None:
            continue
        rows.append({
            "exp_no": ei + 1 if e is not None else None,
            "exp": _clip(e, max_len) if e is not None else None,
            "act_no": ai + 1 if a is not None else None,
            "act": _clip(a, max_len) if a is not None else None,
            "differs": (e or "").rstrip() != (a or "").rstrip() or (e is None) != (a is None),
            "anchor": k == 0,
        })
    return {"rows": rows, "expected_lines": len(el), "actual_lines": len(al)}
