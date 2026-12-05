import json

import pytest
from fastapi.testclient import TestClient

from app.main import LANGUAGES, app


@pytest.fixture(scope="module")
def client():
    # One event loop for the whole module, as in the real server: runs started by
    # POST /api/runs keep executing on that loop after the request returns.
    with TestClient(app) as c:
        yield c

H = {"X-CFIDE": "1"}
CPP = next((k for k in ("cpp23", "cpp20") if k in LANGUAGES), None)


def test_problem_crud_round_trip(client):
    p = client.post("/api/problems", json={"name": "A. Test"}, headers=H).json()
    assert p["name"] == "A. Test" and len(p["tests"]) == 1 and p["source"]
    p2 = client.put(f"/api/problems/{p['id']}", headers=H, json={
        "time_limit_ms": 1500, "tests": [{"id": "x", "input": "1 2", "expected": "3"}]}).json()
    assert p2["time_limit_ms"] == 1500 and p2["tests"] == [{"id": "x", "input": "1 2", "expected": "3"}]
    assert any(row["id"] == p["id"] for row in client.get("/api/problems").json())
    assert client.delete(f"/api/problems/{p['id']}", headers=H).json() == {"ok": True}
    assert client.get(f"/api/problems/{p['id']}").status_code == 404


def test_mutations_need_custom_header_and_same_origin(client):
    assert client.post("/api/problems", json={}).status_code == 403
    r = client.post("/api/problems", json={}, headers={**H, "Origin": "https://evil.example"})
    assert r.status_code == 403
    r = client.get("/api/problems", headers={"Host": "attacker.example"})
    assert r.status_code == 403


@pytest.mark.skipif(CPP is None, reason="g++ not installed")
def test_run_streams_events(client):
    src = "#include <bits/stdc++.h>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}"
    run = client.post("/api/runs", headers=H, json={
        "language": CPP, "source": src, "time_limit_ms": 1000, "memory_limit_mb": 256,
        "tests": [{"id": "t1", "input": "1 2", "expected": "3"}, {"id": "t2", "input": "1 1", "expected": "3"}],
    }).json()
    events = []
    with client.stream("GET", f"/api/runs/{run['run_id']}/events") as s:
        for line in s.iter_lines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
    types = [e["type"] for e in events]
    assert types[0] == "compiling" and types[1] == "compile" and types[-1] == "done"
    verdicts = {e["result"]["id"]: e["result"]["verdict"] for e in events if e["type"] == "case"}
    assert verdicts == {"t1": "AC", "t2": "WA"}
    assert events[-1]["verdict"] == "WA"


def test_competitive_companion_import_creates_then_updates(client):
    payload = {
        "name": "B. Imported", "group": "Codeforces - Round", "url": "https://codeforces.com/contest/1/problem/B",
        "interactive": False, "memoryLimit": 512, "timeLimit": 3000,
        "tests": [{"input": "1\n", "output": "2\n"}, {"input": "5\n", "output": "6\n"}],
        "testType": "single", "input": {"type": "stdin"}, "output": {"type": "stdout"},
    }
    r = client.post("/", json=payload, headers={"Origin": "chrome-extension://abc"}).json()
    p = client.get(f"/api/problems/{r['id']}").json()
    assert p["memory_limit_mb"] == 512 and p["time_limit_ms"] == 3000 and len(p["tests"]) == 2
    client.put(f"/api/problems/{p['id']}", headers=H, json={"source": "// my work"})
    r2 = client.post("/", json={**payload, "tests": [{"input": "9\n", "output": "10\n"}]}).json()
    p2 = client.get(f"/api/problems/{r2['id']}").json()
    assert r2["id"] == r["id"] and p2["source"] == "// my work" and len(p2["tests"]) == 1
    assert client.post("/", json=payload, headers={"Origin": "https://evil.example"}).status_code == 403
