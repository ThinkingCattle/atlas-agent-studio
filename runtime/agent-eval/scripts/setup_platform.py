"""Create the dedicated Atlas domain/project and register the DeepSeek judge model.

Idempotent: re-running reuses existing domain/project/model. The DeepSeek key is read
from runtime/secrets/deepseek.key and sent only to the local API; never printed.
"""

import json
import os
import sys

import httpx

BASE = "http://127.0.0.1:8000"
ROOT = r"D:\GitSpace\Atlas"
RUNTIME = os.path.join(ROOT, "runtime", "agent-eval")
STATE_PATH = os.path.join(RUNTIME, "platform-state.json")
KEY_PATH = os.path.join(ROOT, "runtime", "secrets", "deepseek.key")

DOMAIN_CODE = "atlas"
PROJECT_CODE = "atlas-studio-qa"
MODEL_CODE = "DEEPSEEK-FLASH-JUDGE"


def save(state):
    with open(STATE_PATH, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)


def main():
    state = {}
    if os.path.exists(STATE_PATH):
        with open(STATE_PATH, encoding="utf-8") as f:
            state = json.load(f)

    client = httpx.Client(base_url=BASE, timeout=90)
    r = client.post("/api/v1/auth/login", json={"username": "admin", "password": "admin123"})
    r.raise_for_status()
    token = r.json()["access_token"]
    auth = {"Authorization": f"Bearer {token}"}

    # 1) domain. Bootstrap with any existing project header: the platform requires
    # project context even for /workspaces/my (DEFAULT_PROJECT_CODE does not exist yet).
    boot_project = state.get("project_id") or 1
    h_boot = {**auth, "X-Project-Id": str(boot_project)}
    r = client.get("/api/v1/workspaces/my", headers=h_boot)
    r.raise_for_status()
    data = r.json()
    domains = {d["domain"]["code"]: d["domain"] for d in data["domains"]}
    print("domains:", {k: v["id"] for k, v in domains.items()})
    domain = domains.get(DOMAIN_CODE)
    if domain is None:
        r = client.post(
            "/api/v1/workspaces/domains",
            headers=h_boot,
            json={
                "code": DOMAIN_CODE,
                "name": "Atlas 评测域",
                "description": "Atlas 真实用例评测专用域",
                "provision_default_projects": False,
            },
        )
        print("create domain:", r.status_code, r.text[:300])
        r.raise_for_status()
        domain = r.json()["domain"]

    # 2) project
    projects = {}
    for d in data["domains"]:
        for p in d["projects"]:
            projects[p["code"]] = p
    project = projects.get(PROJECT_CODE)
    if project is None:
        r = client.post(
            "/api/v1/workspaces/projects",
            headers=h_boot,
            json={
                "domain_id": domain["id"],
                "code": PROJECT_CODE,
                "name": "Atlas Studio QA 评测项目",
                "stage": "QA",
                "description": "Atlas 真实用例（Studio / Cypher / Ontology）批量评测",
                "max_concurrency": 5,
                "trace_retention_days": 30,
                "execution_retention_days": 90,
                "task_retention_days": 90,
            },
        )
        print("create project:", r.status_code, r.text[:500])
        r.raise_for_status()
        project = r.json()
    pid = project["id"]
    print("project:", pid, project.get("code"), project.get("stage"), project.get("name"))
    state.update(
        {
            "domain_id": domain["id"],
            "domain_code": DOMAIN_CODE,
            "project_id": pid,
            "project_code": PROJECT_CODE,
        }
    )

    h = {**auth, "X-Project-Id": str(pid)}
    me = client.get("/api/v1/auth/me", headers=h)
    print("me with project:", me.status_code, me.json().get("username"))

    # 3) model
    r = client.get("/api/v1/models", headers=h, params={"page": 1, "page_size": 100})
    r.raise_for_status()
    items = r.json()["items"]
    print("models before:", [(m["id"], m["code"], m["role"], m["scope_type"]) for m in items])
    model = next((m for m in items if m["code"] == MODEL_CODE), None)
    api_key = open(KEY_PATH, encoding="utf-8").read().strip()
    if not api_key:
        raise SystemExit("empty deepseek key file")
    payload = {
        "code": MODEL_CODE,
        "name": "DeepSeek Flash 裁判",
        "role": "JUDGE",
        "connection_type": "OPENAI_COMPATIBLE",
        "provider": "deepseek",
        "base_url": "https://api.deepseek.com/v1",
        "model_name": "deepseek-flash",
        "api_key": api_key,
        "temperature": 0.0,
        "max_tokens": 4096,
        "timeout_seconds": 120.0,
        "rpm_limit": 60,
        "max_retries": 2,
        "response_format_json": True,
        "is_active": True,
        "scope": "STAGE",
    }
    if model is None:
        r = client.post("/api/v1/models", headers=h, json=payload)
        print("create model:", r.status_code, r.text[:400])
        r.raise_for_status()
        model = r.json()
    else:
        print("model exists:", model["id"])
    mid = model["id"]
    print(
        "model:",
        mid,
        model["code"],
        model["model_name"],
        model["base_url"],
        "masked_key=",
        model.get("api_key_masked"),
    )
    state.update(
        {
            "model_id": mid,
            "model_code": MODEL_CODE,
            "model_name": "deepseek-flash",
            "model_base_url": "https://api.deepseek.com/v1",
            "judge_role": "JUDGE",
        }
    )

    # 4) live connectivity test (actual DeepSeek call)
    r = client.post(f"/api/v1/models/{mid}/test", headers=h)
    print("model test:", r.status_code)
    try:
        result = r.json()
        print("test result:", {k: (v[:200] if isinstance(v, str) else v) for k, v in result.items()})
        state["model_test"] = result
    except Exception:
        print(r.text[:500])
    save(state)
    with open(os.path.join(RUNTIME, "admin.token"), "w", encoding="utf-8") as f:
        f.write(token)
    print("saved", STATE_PATH)


if __name__ == "__main__":
    sys.exit(main())
