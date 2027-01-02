import json

import httpx

c = httpx.Client(timeout=60)
tok = open(r"D:\GitSpace\Atlas\runtime\agent-eval\admin.token", encoding="utf-8").read().strip()
AUTH = {"Authorization": f"Bearer {tok}"}
for pid in (2, 7):
    r = c.get("http://127.0.0.1:8000/api/v1/environments/9" if pid == 2 else "http://127.0.0.1:8000/api/v1/environments/22", headers={**AUTH, "X-Project-Id": str(pid)})
    print("env9/22 fetch", pid, r.status_code)
    if r.status_code == 200:
        d = r.json()
        keep = {k: d.get(k) for k in ("id", "code", "base_url", "health_path", "api_method", "api_path", "headers_template", "body_template", "is_stream", "extractors", "variables", "visibility", "timeout_seconds", "max_concurrency", "verify_ssl", "session_mode", "is_active")}
        print(json.dumps(keep, ensure_ascii=False, indent=1)[:3000])

r = c.post("http://127.0.0.1:8002/api/v1/chat", json={"query": "查询13800138000本月的账单", "session_id": "smoke-1", "history": []}, headers={"X-Tenant-Id": "tenant-default"})
print("mock target /api/v1/chat", r.status_code)
print(r.text[:1500])
