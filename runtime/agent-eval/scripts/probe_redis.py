import re
import urllib.request

for url in [
    "https://github.com/redis-windows/redis-windows/releases/expanded_assets/8.12.2",
    "https://github.com/redis-windows/redis-windows/releases/tag/8.12.2",
    "https://github.com/redis-windows/redis-windows/releases/expanded_assets/8.10.3",
]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "atlas-infra/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            html = r.read().decode("utf-8", "ignore")
        print("URL", url, "len", len(html))
        links = sorted(set(re.findall(r"/redis-windows/redis-windows/releases/download/[^\"'<> ]+", html)))
        for link in links:
            print("  ASSET", link)
    except Exception as e:
        print("URL", url, "failed", repr(e))
