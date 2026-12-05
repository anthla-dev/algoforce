from app.checkers import check
from app.diff import diff_window


def test_tokens_ignore_whitespace_layout():
    assert check("tokens", "1 2\n3\n", "1\n2 3").ok
    assert check("tokens", "1 2 3\n", "  1   2\t3  \n\n\n").ok
    assert check("tokens", "a\r\nb\r\n", "a\nb\n").ok


def test_tokens_mismatch_reports_position_and_line():
    r = check("tokens", "1 2\n3 4\n", "1 2\n3 5\n")
    assert not r.ok
    assert "4th token" in r.message and "'4'" in r.message and "'5'" in r.message
    assert (r.expected_line, r.actual_line) == (1, 1)


def test_tokens_extra_and_missing():
    assert "extra output" in check("tokens", "1", "1 2").message
    assert "ended early" in check("tokens", "1 2", "1").message
    assert check("tokens", "", "").ok
    assert not check("tokens", "", "x").ok


def test_tokens_case_insensitive():
    assert check("tokens_ci", "YES\nNo", "yes\nNO").ok
    assert not check("tokens", "YES", "yes").ok


def test_float_absolute_or_relative():
    assert check("float", "0.3333333", "0.33333335", 1e-6).ok
    assert check("float", "1000000.0", "1000000.5", 1e-6).ok      # relative error 5e-7
    assert not check("float", "1.0", "1.00001", 1e-6).ok
    assert check("float", "2 abc", "2.0000001 abc", 1e-6).ok       # non-numbers compared exactly
    assert not check("float", "abc", "abd", 1e-6).ok
    assert "number differs" in check("float", "1.5", "1.6", 1e-6).message


def test_lines_mode():
    assert check("lines", "a b\nc\n", "a b  \nc\n\n").ok
    r = check("lines", "a b\nc\n", "a  b\nc\n")
    assert not r.ok and "whitespace differs" in r.message
    assert not check("lines", "a\nb\n", "a\n").ok


def test_exact_mode():
    assert check("exact", "a\nb\n", "a\r\nb\r\n").ok
    assert not check("exact", "a\nb\n", "a\nb").ok
    assert not check("exact", "a \n", "a\n").ok


def test_diff_window_marks_mismatch():
    exp = "\n".join(str(i) for i in range(100)) + "\n"
    act = exp.replace("\n50\n", "\n51\n")
    r = check("tokens", exp, act)
    d = diff_window(exp, act, r.expected_line, r.actual_line)
    anchor = next(row for row in d["rows"] if row["anchor"])
    assert anchor["exp"] == "50" and anchor["act"] == "51" and anchor["differs"]
    assert len(d["rows"]) == 13
