"""Read-only poller: wait until project 7 has no RUNNING/PENDING tasks (or timeout)."""

import sys
import time

import httpx

RUNTIME = r"D:\GitSpace\Atlas\runtime\agent-eval"
tok = open(RUNTIME + r"\admin.token", encoding="utf-8").read().strip()
h = {"Authorization": f"Bearer {tok}", "X-Project-Id": "7"}
c = httpx.Client(base_url="http://127.0.0.1:8000", timeout=30)
deadline = time.time() + int(sys.argv[1] if len(sys.argv) > 1 else 240)
while True:
    r = c.get("/api/v1/tasks", headers=h, params={"page": 1, "page_size": 50})
    items = sorted(r.json()["items"], key=lambda t: t["id"])
    running = [t for t in items if t["status"] in {"RUNNING", "PENDING"}]
    done = [t for t in items if t["status"] in {"COMPLETED", "FAILED", "ABORTED"}]
    print(time.strftime("%H:%M:%S"), "tasks=", len(items), "done=", len(done), "running=", [(t["id"], t["name"], f"{t['finished_cases']}/{t['total_cases']}") for t in running], flush=True)
    if not running:
        break
    if time.time() > deadline:
        print("POLL TIMEOUT", flush=True)
        break
    time.sleep(20)
print("--- final task table ---", flush=True)
for t in items:
    print(t["id"], t["status"], f"{t['finished_cases']}/{t['total_cases']}", "pass=", t["pass_count"], "fail=", t["fail_count"], "error=", t["error_count"], t["name"], flush=True)
