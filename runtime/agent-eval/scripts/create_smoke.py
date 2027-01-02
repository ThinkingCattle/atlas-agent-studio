"""End-to-end smoke: built-in mock target + real DeepSeek judge through worker/DB/Redis.

Creates (idempotently) in project atlas-studio-qa (id 7):
  env  SMOKE-MOCK-OFFLINE  -> built-in mock target http://127.0.0.1:8002
  case SMOKE-MOCK-001      -> single-turn bill query, judge_model_ids=[10] (DeepSeek)
  task "SMOKE 内置Mock + DeepSeek裁判 冒烟" with auto_start=true
Then polls the task and prints execution/judge evidence.
"""

import json
import os
import sys
import time

import httpx

BASE = "http://127.0.0.1:8000"
RUNTIME = r"D:\GitSpace\Atlas\runtime\agent-eval"
STATE_PATH = os.path.join(RUNTIME, "smoke-state.json")
PROJECT_ID = 7
JUDGE_MODEL_ID = 10
ENV_CODE = "SMOKE-MOCK-OFFLINE"
CASE_CODE = "SMOKE-MOCK-001"
TASK_NAME = "SMOKE 内置Mock + DeepSeek裁判 冒烟"

ENV_PAYLOAD = {
    "code": ENV_CODE,
    "name": "冒烟-内置Mock被测(8002)",
    "description": "agent-eval 内置 mock_servers.target_api 被测 Agent，用于平台全链路冒烟",
    "base_url": "http://127.0.0.1:8002",
    "health_path": "/health",
    "api_method": "POST",
    "api_path": "/api/v1/chat",
    "headers_template": {"Content-Type": "application/json"},
    "body_template": {
        "query": "{{query}}",
        "session_id": "{{session_id}}",
        "history": "{{history}}",
    },
    "is_stream": False,
    "extractors": {
        "final_answer": "$.data.answer",
        "session_id": "$.data.session_id",
        "intent": "$.data.intent",
        "generated_sql": "$.data.generated_sql",
        "api_params": "$.data.api_params",
        "raw_db_data": "$.data.raw_db_data",
        "tool_calls": "$.data.tool_calls",
    },
    "session_mode": "SERVER_RETURNED",
    "timeout_seconds": 60.0,
    "max_concurrency": 5,
    "verify_ssl": False,
    "is_active": True,
    "visibility": "SHARED",
    "variables": [],
}

CASE_PAYLOAD = {
    "code": CASE_CODE,
    "name": "冒烟：内置Mock账单查询（DeepSeek裁判）",
    "description": "平台全链路冒烟用例：内置 mock target + 真实 DeepSeek 裁判 + 规则硬校验",
    "case_type": "SINGLE",
    "status": "ACTIVE",
    "priority": "P2",
    "tags": ["SMOKE", "MOCK"],
    "environment_id": None,  # filled after env creation
    "query": "查询13800138000本月的账单",
    "expected_answer": "按最近一期账期 2026-10 口径，手机号 13800138000 的账单总额为 ¥268.50，共 4 项费用。",
    "expected_rules": {
        "amounts": [
            {"label": "账单总额", "value": 268.5, "tolerance": 0.01, "aliases": ["账单总额", "bill_total"]}
        ]
    },
    "judge_model_ids": [JUDGE_MODEL_ID],
    "judge_strategy": "AVG",
    "grading_mode": "LEGACY",
    "request_variables": {},
}


def main():
    state = {}
    if os.path.exists(STATE_PATH):
        with open(STATE_PATH, encoding="utf-8") as f:
            state = json.load(f)

    c = httpx.Client(base_url=BASE, timeout=120)
    tok = c.post("/api/v1/auth/login", json={"username": "admin", "password": "admin123"}).json()["access_token"]
    h = {"Authorization": f"Bearer {tok}", "X-Project-Id": str(PROJECT_ID)}

    # --- env ---
    envs = c.get("/api/v1/environments", headers=h, params={"page": 1, "page_size": 100}).json()["items"]
    env = next((e for e in envs if e["code"] == ENV_CODE), None)
    if env is None:
        r = c.post("/api/v1/environments", headers=h, json=ENV_PAYLOAD)
        print("create env:", r.status_code, r.text[:300])
        r.raise_for_status()
        env = r.json()
    env_id = env["id"]
    print("env:", env_id, env["code"], env["base_url"], "is_active=", env["is_active"])
    r = c.post(f"/api/v1/environments/{env_id}/health-check", headers=h)
    print("health-check:", r.status_code, r.text[:300])
    state["env_id"] = env_id

    # --- case ---
    r = c.get("/api/v1/cases", headers=h, params={"page": 1, "page_size": 10, "keyword": CASE_CODE})
    existing = [x for x in r.json()["items"] if x["code"] == CASE_CODE]
    if existing:
        case = existing[0]
        print("case exists:", case["id"])
    else:
        payload = dict(CASE_PAYLOAD)
        payload["environment_id"] = env_id
        r = c.post("/api/v1/cases", headers=h, json=payload)
        print("create case:", r.status_code, r.text[:500])
        r.raise_for_status()
        case = r.json()
    case_id = case["id"]
    print("case:", case_id, case["code"], "judge_model_ids=", case.get("judge_model_ids"), "grading_mode=", case.get("grading_mode"))
    state["case_id"] = case_id

    # --- task ---
    payload = {
        "name": TASK_NAME,
        "description": "内置 mock target + DeepSeek deepseek-flash 裁判 + 规则硬校验，验证 PG/Redis/worker/judge 全链路",
        "environment_id": env_id,
        "case_scope": "SELECTED",
        "case_ids": [case_id],
        "concurrency": 1,
        "qps_limit": 1.0,
        "retry_on_error": False,
        "max_error_retries": 0,
        "retry_on_env_error": False,
        "max_env_retries": 0,
        "retry_backoff_seconds": 1.0,
        "enable_self_check": False,
        "schedule_type": "IMMEDIATE",
        "repeat_rounds": 1,
        "auto_start": True,
    }
    r = c.post("/api/v1/tasks", headers=h, json=payload)
    print("create task:", r.status_code, r.text[:500])
    r.raise_for_status()
    task = r.json()
    task_id = task["id"]
    print("task:", task_id, task["code"], task["status"])
    state["task_id"] = task_id
    with open(STATE_PATH, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)

    # --- poll ---
    deadline = time.time() + 240
    last = None
    while time.time() < deadline:
        t = c.get(f"/api/v1/tasks/{task_id}", headers=h).json()
        sig = (t["status"], t["finished_cases"], t["pass_count"], t["fail_count"], t["error_count"])
        if sig != last:
            print("task progress:", sig, "unfinished=", t.get("unfinished_cases"), "summary=", t.get("summary"), "error=", t.get("error_message"))
            last = sig
        if t["status"] in {"COMPLETED", "FAILED", "ABORTED"}:
            break
        time.sleep(3)
    else:
        print("TIMEOUT waiting task")
        t = c.get(f"/api/v1/tasks/{task_id}", headers=h).json()
    state["task_status"] = t["status"]
    state["task_summary"] = t.get("summary")
    print("final task:", t["status"], "finished", t["finished_cases"], "/", t["total_cases"], "pass", t["pass_count"], "fail", t["fail_count"], "error", t["error_count"], "summary", t.get("summary"))

    # --- executions ---
    r = c.get(f"/api/v1/tasks/{task_id}/executions", headers=h, params={"page": 1, "page_size": 10})
    print("task executions:", r.status_code, r.text[:800])
    items = r.json().get("items", [])
    if items:
        ex_id = items[0]["id"]
        state["execution_id"] = ex_id
        r = c.get(f"/api/v1/executions/{ex_id}", headers=h)
        detail = r.json()
        state["execution_detail"] = detail
        keys = sorted(detail.keys())
        print("execution keys:", keys)
        print("execution status:", detail.get("status"), "score:", detail.get("total_score"), "issue:", detail.get("issue_type"))
        for k in ("final_answer", "answer", "judge_result", "judge_results", "rule_result", "rule_details", "raw_judge", "judge_raw", "error_message"):
            if k in detail:
                v = detail[k]
                text = json.dumps(v, ensure_ascii=False)[:1200] if not isinstance(v, str) else v[:1200]
                print(f"  {k}: {text}")
        raw = c.get(f"/api/v1/executions/{ex_id}/raw", headers=h)
        state["execution_raw_status"] = raw.status_code
        print("raw endpoint:", raw.status_code, raw.text[:300])

    with open(STATE_PATH, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)
    print("saved", STATE_PATH)


if __name__ == "__main__":
    sys.exit(main())
