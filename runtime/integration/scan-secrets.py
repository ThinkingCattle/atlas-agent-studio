"""Scan workspace text files for accidental copies of the DeepSeek API key.

The key is read from runtime/secrets/deepseek.key and never printed. Only paths are
reported. Known intentional locations are listed separately; everything else is a
possible leak that must be fixed before delivery.
"""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
KEY = (ROOT / "runtime" / "secrets" / "deepseek.key").read_text(encoding="ascii").strip()
INTENTIONAL = {
    "runtime/secrets/deepseek.key",
    "atlas-agent-studio/.data/store.json",
}
SKIP_DIR_NAMES = {
    ".git", "node_modules", ".venv", "__pycache__", "pgdata", "pgsql", "redis",
    "redis-msys2", "sessions", "traces", ".tmp-opencode-setup", "venv",
    # pnpm's v11 "project snapshot" is a junction back to the project root, not
    # an independent copy. Traversing it reports the intentional
    # atlas-agent-studio/.data/store.json a second time (and deleting through
    # that path would delete the real data).
    ".pnpm-store",
}
SKIP_SUFFIXES = {
    ".exe", ".dll", ".node", ".dylib", ".so", ".zip", ".png", ".jpg", ".jpeg",
    ".gif", ".webp", ".pdf", ".xlsx", ".xlsm", ".db", ".sqlite", ".sqlite3",
    ".pdb", ".lib", ".a", ".pyc", ".woff", ".woff2", ".ttf", ".ico", ".mp4",
}
MAX_BYTES = 8_000_000
hits = []
scanned = 0
for path in ROOT.rglob("*"):
    if not path.is_file():
        continue
    rel = path.relative_to(ROOT).as_posix()
    if rel in INTENTIONAL:
        continue
    if any(part in SKIP_DIR_NAMES for part in path.relative_to(ROOT).parts):
        continue
    if path.suffix.lower() in SKIP_SUFFIXES:
        continue
    try:
        if path.stat().st_size > MAX_BYTES:
            continue
        raw = path.read_bytes()
    except OSError:
        continue
    if b"\x00" in raw[:4096]:
        continue
    scanned += 1
    if KEY.encode("utf-8") in raw:
        hits.append(rel)

print(f"scanned_text_files={scanned}")
print(f"possible_leaks={len(hits)}")
for hit in hits:
    print("LEAK", hit)
if hits:
    sys.exit(1)
print("OK: no accidental key copies outside intentional local stores")
