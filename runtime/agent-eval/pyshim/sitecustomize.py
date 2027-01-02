"""Workaround for this Windows sandbox: Python 3.14 applies os.mkdir(mode=0o700)
as a restrictive DACL, and the DSH sandbox token then cannot write inside the
directory (pip/ensurepip temp dirs fail with PermissionError).

Only mode 0o700 is relaxed; everything else is passed through unchanged.
Applies to any Python process started with PYTHONPATH pointing at this dir.
"""

import os

_orig_mkdir = os.mkdir


def _mkdir(path, mode=0o777, *args, **kwargs):
    if mode == 0o700:
        mode = 0o777
    return _orig_mkdir(path, mode, *args, **kwargs)


os.mkdir = _mkdir
