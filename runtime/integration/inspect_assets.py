import glob
import json
import os
import re
import zipfile

PAT = re.compile(r"https?://[^\s\"'<>]+|localhost:\d+|127\.0\.0\.1:\d+|800[4-9]|Cypher|SQL|duckdb|sqlite", re.I)

for path in sorted(glob.glob("atlas-agent-studio/atlas-platform/agent-assets/studio/*.zip")):
    print("\n##", os.path.basename(path))
    zf = zipfile.ZipFile(path)
    hits = set()
    for name in zf.namelist():
        if not name.endswith((".json", ".js", ".ts", ".md", ".prompt")):
            continue
        text = zf.read(name).decode("utf-8", "ignore")
        for match in PAT.finditer(text):
            hits.add(match.group(0))
    for item in sorted(hits):
        print("  ", item)
    for name in zf.namelist():
        if name.endswith(("used-tools.json", "used-workflow.json")):
            print("  --", name, zf.read(name).decode("utf-8", "ignore")[:500])
