import re
import urllib.request


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "atlas-infra/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "ignore")


for tag in ["v5.0.14.1", "v5.0.14"]:
    try:
        html = fetch(f"https://github.com/tporadowski/redis/releases/expanded_assets/{tag}")
        print("TAG", tag, "len", len(html))
        for a in sorted(set(re.findall(r"/tporadowski/redis/releases/download/[^\"'<> ]+", html))):
            print("  ASSET", a)
    except Exception as e:
        print("TAG", tag, "failed", repr(e))
