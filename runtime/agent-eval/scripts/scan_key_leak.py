"""Scan runtime logs / reports / repo for accidental DeepSeek key material.

Prints only file paths + counts, never the key itself.
"""

import os

ROOT = r"D:\GitSpace\Atlas"
KEY = open(os.path.join(ROOT, "runtime", "secrets", "deepseek.key"), encoding="utf-8").read().strip()
targets = [
    os.path.join(ROOT, "runtime", "agent-eval", "logs"),
    os.path.join(ROOT, "agent-eval", "logs"),
    os.path.join(ROOT, "reports"),
    os.path.join(ROOT, "agent-eval", "backend"),
    os.path.join(ROOT, "agent-eval", "frontend", "src"),
    os.path.join(ROOT, "runtime", "agent-eval", "scripts"),
]
exclude_dirs = {".venv", "node_modules", "__pycache__", ".git"}
hits = []
scanned = 0
for base in targets:
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = [d for d in dirnames if d not in exclude_dirs]
        for fn in filenames:
            path = os.path.join(dirpath, fn)
            if os.path.getsize(path) > 20 * 1024 * 1024:
                continue
            try:
                with open(path, "rb") as f:
                    data = f.read()
            except OSError:
                continue
            scanned += 1
            if KEY.encode() in data:
                hits.append(path)
print("scanned files:", scanned)
print("files containing key material:", len(hits))
for h in hits:
    print("  LEAK:", h)
