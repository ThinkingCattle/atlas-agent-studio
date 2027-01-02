"""Launch a long-running process detached from the current tool-call job.

Tries CREATE_BREAKAWAY_FROM_JOB | CREATE_NEW_PROCESS_GROUP so the child survives
after the launching shell exits. Writes a PID file next to the logs.
Usage: python run_detached.py <name> <pidfile> <outlog> <errlog> <cwd> -- <exe> [args...]

Console mode (Windows):
  default/hidden Uses CREATE_NO_WINDOW without DETACHED_PROCESS: the process gets an
                 invisible console and any child processes (PostgreSQL backends,
                 venv redirector -> real Python, console helpers) inherit it.
  detached       opt-in DSH_DETACH_CONSOLE_MODE=detached. Uses DETACHED_PROCESS (no
                 console). Do not use for console servers that spawn children: each
                 child then allocates a visible console window -> "piles of windows".
"""

import os
import subprocess
import sys
import time

CREATE_BREAKAWAY_FROM_JOB = 0x01000000
DETACHED_PROCESS = 0x00000008
CREATE_NEW_PROCESS_GROUP = 0x00000200
CREATE_NO_WINDOW = 0x08000000

name, pidfile, outlog, errlog, cwd = sys.argv[1:6]
assert sys.argv[6] == "--", sys.argv[6]
cmd = sys.argv[7:]

for p in (outlog, errlog):
    os.makedirs(os.path.dirname(os.path.abspath(p)), exist_ok=True)
os.makedirs(os.path.dirname(os.path.abspath(pidfile)), exist_ok=True)

hidden_console = os.environ.get("DSH_DETACH_CONSOLE_MODE", "hidden").strip().lower() != "detached"
base_flags = CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
if not hidden_console:
    base_flags |= DETACHED_PROCESS
flags = CREATE_BREAKAWAY_FROM_JOB | base_flags
out = open(outlog, "ab")
err = open(errlog, "ab")
try:
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        stdout=out,
        stderr=err,
        creationflags=flags,
        close_fds=True,
        env=os.environ.copy(),
    )
except OSError as exc:
    print(f"[detach] breakaway launch failed ({exc}); retrying without BREAKAWAY_FROM_JOB", flush=True)
    flags = base_flags
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        stdout=out,
        stderr=err,
        creationflags=flags,
        close_fds=True,
        env=os.environ.copy(),
    )
time.sleep(1.0)
alive = proc.poll() is None
with open(pidfile, "w", encoding="ascii") as f:
    f.write(str(proc.pid))
print(f"[detach] {name} pid={proc.pid} alive_after_1s={alive}", flush=True)
