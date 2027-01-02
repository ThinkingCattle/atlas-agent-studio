import json

import httpx

RUNTIME = r"D:\GitSpace\Atlas\runtime\agent-eval"
tok = open(RUNTIME + r"\admin.token", encoding="utf-8").read().strip()
h = {"Authorization": f"Bearer {tok}", "X-Project-Id": "7"}

c = httpx.Client(timeout=30)
for path in ("/health", "/health/ready", "/api/v1/ops/health", "/api/v1/ops/workers"):
    r = c.get("http://127.0.0.1:8000" + path, headers=h)
    print("GET", path, r.status_code, r.text[:1200])

r = c.get("http://127.0.0.1:5173/")
print("FRONTEND /", r.status_code, "len", len(r.text), "has_app_div", '<div id="app">' in r.text)
for path in ("/health", "/api/v1/auth/registration-config", "/src/main.ts"):
    r = c.get("http://127.0.0.1:5173" + path)
    print("FRONTEND proxy", path, r.status_code, "len", len(r.text), r.text[:120].replace("\n", " "))
