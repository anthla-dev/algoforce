"""Golden corpus: programs with known verdicts, run through the real judge."""

import asyncio

import pytest

from app.judge import CaseSpec, RunSpec, execute_run, new_run
from app.languages import detect_languages

LANGS = detect_languages()
CPP = next((LANGS[k] for k in ("cpp20", "cpp23") if k in LANGS), None)
needs_cpp = pytest.mark.skipif(CPP is None, reason="g++ not installed")


def judge(lang, source, cases, tl=1000, ml=256, checker="tokens", cancel_after=None):
    async def go():
        run = new_run()
        spec = RunSpec(language=lang, source=source,
                       cases=[CaseSpec(str(i), inp, exp) for i, (inp, exp) in enumerate(cases)],
                       time_limit_ms=tl, memory_limit_mb=ml, checker=checker, eps=1e-6)
        task = asyncio.create_task(execute_run(run, spec))
        if cancel_after is not None:
            await asyncio.sleep(cancel_after)
            run.cancel.set()
        await task
        return run.events

    events = asyncio.run(go())
    compile_ev = next(e for e in events if e["type"] == "compile")
    results = [e["result"] for e in events if e["type"] == "case"]
    done = next(e for e in events if e["type"] == "done")
    return compile_ev, sorted(results, key=lambda r: int(r["id"])), done


def one(lang, source, inp="", exp=None, **kw):
    _, results, _ = judge(lang, source, [(inp, exp)], **kw)
    return results[0]


AB = "#include <bits/stdc++.h>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<\"\\n\";}\n"


@needs_cpp
def test_accepted_and_wrong_answer_and_summary():
    c, results, done = judge(CPP, AB, [("1 2\n", "3\n"), ("2 2", "5"), ("5 5", None)])
    assert c["ok"]
    assert [r["verdict"] for r in results] == ["AC", "WA", "RAN"]
    assert results[1]["diff"]["rows"][0]["exp"] == "5"
    assert done["verdict"] == "WA" and done["first_failed"] == "1" and done["passed"] == 1
    # Peak RSS must be the program's own, not the server process it was spawned from.
    assert results[0]["memory_kb"] < 10 * 1024


@needs_cpp
def test_compile_error_has_diagnostics():
    c, results, done = judge(CPP, "int main() { return x; }\n", [("", "")])
    assert not c["ok"] and done["verdict"] == "CE" and results == []
    assert c["diagnostics"][0]["line"] == 1 and c["diagnostics"][0]["severity"] == "error"


@needs_cpp
def test_second_compile_is_cached():
    src = AB + "// cache probe\n"
    first, _, _ = judge(CPP, src, [("1 1", "2")])
    second, _, _ = judge(CPP, src, [("1 1", "2")])
    assert not first["cached"] and second["cached"]


@needs_cpp
def test_tle_cpu():
    r = one(CPP, "int main(){volatile unsigned long long x=0; for(;;) x++;}")
    assert r["verdict"] == "TLE" and "CPU time" in r["reason"]
    assert 1000 < r["time_ms"] < 2500


@needs_cpp
def test_tle_wall_when_sleeping():
    r = one(CPP, "#include <unistd.h>\nint main(){sleep(30);}")
    assert r["verdict"] == "TLE" and "wall-clock" in r["reason"]
    assert r["time_ms"] < 200


@needs_cpp
def test_mle_touched_memory():
    src = "#include <bits/stdc++.h>\nint main(){std::vector<char> v(300<<20, 1); std::cout<<(int)v[12345];}"
    r = one(CPP, src, exp="1")
    assert r["verdict"] == "MLE", r
    assert r["memory_kb"] > 256 * 1024


@needs_cpp
def test_mle_bad_alloc():
    src = "#include <bits/stdc++.h>\nint main(){std::vector<long long> v(1LL<<30); std::cout<<v[1];}"
    r = one(CPP, src, exp="0")
    assert r["verdict"] == "MLE" and "bad_alloc" in r["reason"]


@needs_cpp
@pytest.mark.parametrize("body,needle", [
    ("volatile int* p = nullptr; *p = 1;", "SIGSEGV"),
    ("int a, b; std::cin >> a >> b; std::cout << a / b;", "SIGFPE"),
    ("assert(false);", "SIGABRT"),
    ("return 3;", "exit code 3"),
])
def test_runtime_errors(body, needle):
    r = one(CPP, "#include <bits/stdc++.h>\nint main(){" + body + "}", inp="1 0\n", exp="0")
    assert r["verdict"] == "RE" and needle in r["reason"], r


@needs_cpp
def test_deep_recursion_fits_256mb_stack():
    src = """#include <bits/stdc++.h>
int depth(int n){ volatile char pad[64]; pad[0] = (char)n; if(n == 0) return pad[0]; return depth(n - 1) + 1 + pad[0]*0; }
int main(){ std::cout << depth(1000000) << "\\n"; }"""
    r = one(CPP, src, exp="1000000")
    assert r["verdict"] == "AC", r


@needs_cpp
def test_output_limit():
    src = "#include <bits/stdc++.h>\nint main(){std::string s(1<<20,'x'); for(;;) fwrite(s.data(),1,s.size(),stdout);}"
    r = one(CPP, src, exp="x")
    assert r["verdict"] == "OLE", r


@needs_cpp
def test_float_checker():
    src = "#include <bits/stdc++.h>\nint main(){printf(\"%.9f\\n\", 1.0/3);}"
    assert one(CPP, src, exp="0.333333", checker="float")["verdict"] == "AC"
    assert one(CPP, src, exp="0.333333", checker="tokens")["verdict"] == "WA"


@needs_cpp
def test_cancel_marks_remaining_skipped():
    src = "#include <unistd.h>\nint main(){sleep(5);}"
    _, results, done = judge(CPP, src, [("", "1"), ("", "1")], tl=3000, cancel_after=1.5)
    assert [r["verdict"] for r in results] == ["SKIP", "SKIP"]
    assert done["verdict"] == "SKIP"


@pytest.mark.skipif("cpp20-debug" not in LANGS, reason="sanitizers unavailable")
def test_debug_build_reports_line():
    src = "#include <bits/stdc++.h>\nusing namespace std;\nint main(){\n  vector<int> v(3);\n  int i; cin >> i;\n  cout << v[i];\n}\n"
    r = one(LANGS["cpp20-debug"], src, inp="5", exp="0")
    assert r["verdict"] == "RE"
    assert r["diagnostics"] and r["diagnostics"][0]["line"] == 6, r["diagnostics"]


@pytest.mark.skipif("python3" not in LANGS, reason="python3 missing")
def test_python_verdicts():
    py = LANGS["python3"]
    assert one(py, "a, b = map(int, input().split())\nprint(a + b)\n", "2 3", "5")["verdict"] == "AC"
    r = one(py, "x = 0\nprint(1 // x)\n", "", "0")
    assert r["verdict"] == "RE" and "ZeroDivisionError" in r["reason"]
    assert r["diagnostics"][0]["line"] == 2
    r = one(py, "a = bytearray(400 * 1024 * 1024)\nprint(len(a))\n", "", "0")
    assert r["verdict"] == "MLE", r


@pytest.mark.skipif("java21" not in LANGS, reason="java missing")
def test_java_verdicts():
    jv = LANGS["java21"]
    ok = ("import java.util.*;\npublic class Solution {\n public static void main(String[] a){\n"
          "  Scanner s = new Scanner(System.in); System.out.println(s.nextInt() + s.nextInt());\n }\n}\n")
    assert one(jv, ok, "2 3", "5", tl=3000)["verdict"] == "AC"
    boom = "public class Main {\n public static void main(String[] a){\n  int z = 0;\n  System.out.println(1 / z);\n }\n}\n"
    r = one(jv, boom, "", "0", tl=3000)
    assert r["verdict"] == "RE" and r["diagnostics"][0]["line"] == 4, r
    big = "public class Main {\n public static void main(String[] a){\n  long[] x = new long[200_000_000];\n  System.out.println(x.length);\n }\n}\n"
    assert one(jv, big, "", "0", tl=3000)["verdict"] == "MLE"
