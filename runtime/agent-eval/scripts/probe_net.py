import json
import re
import shutil
import sys
import urllib.request


def get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": "atlas-infra/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, dict(r.headers), r.read()


def main():
    for drive in ("D:/", "C:/"):
        u = shutil.disk_usage(drive)
        print(drive, "total/free GB:", round(u.total / 2**30, 1), round(u.free / 2**30, 1))
    try:
        req = urllib.request.Request(
            "https://get.enterprisedb.com/postgresql/postgresql-18.6-5-windows-x64-binaries.zip",
            method="HEAD",
            headers={"User-Agent": "atlas-infra/1.0"},
        )
        with urllib.request.urlopen(req, timeout=60) as r:
            print("EDB HEAD", r.status, r.headers.get("Content-Length"), r.headers.get("Last-Modified"))
    except Exception as e:
        print("EDB HEAD failed:", repr(e))
    try:
        st, h, body = get("https://github.com/redis-windows/redis-windows/releases", 60)
        html = body.decode("utf-8", "ignore")
        print("GH redis-windows page", st, len(html))
        links = sorted(set(re.findall(r"/redis-windows/redis-windows/releases/download/[^\"'<> ]+", html)))
        for link in links[:30]:
            print("ASSET", link)
        tags = sorted(set(re.findall(r"/redis-windows/redis-windows/releases/tag/([^\"'<> ]+)", html)))
        print("TAGS", tags[:10])
    except Exception as e:
        print("GH page failed:", repr(e))


if __name__ == "__main__":
    main()
