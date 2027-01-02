"""Resumable downloader using Python 3.14 urllib (system curl/Schannel is broken here)."""
import os
import sys
import time
import urllib.request


def main():
    url, dest = sys.argv[1], sys.argv[2]
    os.makedirs(os.path.dirname(os.path.abspath(dest)), exist_ok=True)
    attempt = 0
    while True:
        attempt += 1
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "atlas-infra/1.0"})
            have = os.path.getsize(dest) if os.path.exists(dest) else 0
            if have:
                req.add_header("Range", f"bytes={have}-")
            with urllib.request.urlopen(req, timeout=120) as r:
                status = r.status
                total = r.headers.get("Content-Length")
                total = int(total) + have if total and status == 206 else (int(total) if total else 0)
                if status == 200:
                    have = 0
                    mode = "wb"
                elif status == 206:
                    mode = "ab"
                else:
                    raise RuntimeError(f"unexpected status {status}")
                print(f"[dl] attempt={attempt} status={status} have={have} total={total}", flush=True)
                t0 = time.time()
                last = t0
                with open(dest, mode) as f:
                    while True:
                        chunk = r.read(1024 * 1024)
                        if not chunk:
                            break
                        f.write(chunk)
                        have += len(chunk)
                        now = time.time()
                        if now - last > 5:
                            speed = have / max(now - t0, 0.001) / 2**20
                            print(f"[dl] {have}/{total} MB={have/2**20:.1f} speed={speed:.1f}MB/s", flush=True)
                            last = now
            size = os.path.getsize(dest)
            if total and size < total:
                raise RuntimeError(f"short read {size}/{total}")
            print(f"[dl] done {dest} size={size}", flush=True)
            return
        except Exception as e:
            print(f"[dl] attempt={attempt} error: {e!r}", flush=True)
            if attempt >= 30:
                raise
            time.sleep(min(5 * attempt, 20))


if __name__ == "__main__":
    main()
