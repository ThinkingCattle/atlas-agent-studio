import json
import sys

import httpx

BASE = "http://127.0.0.1:8000"
OUT = r"D:\GitSpace\Atlas\runtime\agent-eval\openapi.json"


def main():
    r = httpx.get(f"{BASE}/api/v1/openapi.json", timeout=30)
    print("openapi", r.status_code, len(r.content))
    spec = r.json()
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(spec, f, ensure_ascii=False, indent=1)
    paths = sorted(spec["paths"].keys())
    print("paths", len(paths))
    for p in paths:
        methods = ",".join(sorted(m.upper() for m in spec["paths"][p] if m in {"get", "post", "put", "patch", "delete"}))
        print(f"{methods:24s} {p}")

    r = httpx.post(f"{BASE}/api/v1/auth/login", json={"username": "admin", "password": "admin123"}, timeout=30)
    print("login", r.status_code)
    if r.status_code == 200:
        data = r.json()
        token = data["access_token"]
        print("user", data["username"], data["user"]["roles"], "perms", len(data["user"]["permissions"]), "must_change", data["user"].get("must_change_password"))
        with open(r"D:\GitSpace\Atlas\runtime\agent-eval\admin.token", "w", encoding="utf-8") as f:
            f.write(token)
        h = {"Authorization": f"Bearer {token}"}
        me = httpx.get(f"{BASE}/api/v1/auth/me", headers=h, timeout=30)
        print("me", me.status_code, me.text[:300])
    else:
        print(r.text[:500])


if __name__ == "__main__":
    sys.exit(main())
