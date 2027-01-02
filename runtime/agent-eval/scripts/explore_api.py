"""Small read-only explorer for the agent-eval API (admin)."""

import json
import sys

import httpx

BASE = "http://127.0.0.1:8000"
TOKEN = open(r"D:\GitSpace\Atlas\runtime\agent-eval\admin.token", encoding="utf-8").read().strip()
AUTH = {"Authorization": f"Bearer {TOKEN}"}


def headers(pid):
    return {**AUTH, "X-Project-Id": str(pid)}


def show(title, obj, limit=4000):
    text = json.dumps(obj, ensure_ascii=False, indent=1)
    print(f"\n=== {title} ===")
    print(text[:limit])


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else "envs"
    c = httpx.Client(base_url=BASE, timeout=60)
    if what == "envs":
        for pid in (2, 7):
            r = c.get("/api/v1/environments", headers=headers(pid), params={"page": 1, "page_size": 20})
            print("project", pid, "envs", r.status_code, r.text[:1500])
            r2 = c.get("/api/v1/environments", headers=headers(pid), params={"page": 1, "page_size": 20})
            data = r2.json()
            for it in data.get("items", []):
                print("  env", it["id"], it["code"], it["name"], it["base_url"], it.get("api_path"), "visibility=", it.get("visibility"), "keys=", sorted(it.keys()))
    elif what == "envdetail":
        env_id = int(sys.argv[2])
        pid = int(sys.argv[3])
        r = c.get(f"/api/v1/environments/{env_id}", headers=headers(pid))
        show(f"env {env_id} (project {pid})", r.json(), 8000)
    elif what == "tasks":
        pid = int(sys.argv[2])
        r = c.get("/api/v1/tasks", headers=headers(pid), params={"page": 1, "page_size": 20})
        show(f"tasks project {pid}", r.json(), 6000)
    elif what == "cases":
        pid = int(sys.argv[2])
        r = c.get("/api/v1/cases", headers=headers(pid), params={"page": 1, "page_size": 5})
        show(f"cases project {pid}", r.json(), 6000)
    elif what == "models":
        pid = int(sys.argv[2])
        r = c.get("/api/v1/models", headers=headers(pid), params={"page": 1, "page_size": 50})
        show(f"models project {pid}", r.json(), 5000)
    else:
        print("unknown", what)


if __name__ == "__main__":
    main()
