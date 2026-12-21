"""Run browser checks against an isolated server or a local Docker instance."""
import os
import pathlib
import subprocess
import sys
import threading
from urllib.parse import urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server


def run(base):
    origin = urlsplit(base)
    if origin.scheme != "http" or origin.hostname not in ("localhost", "127.0.0.1") or origin.path:
        raise ValueError("TEST_BASE must be a local HTTP origin without a path")
    for suite in sys.argv[1:]:
        subprocess.run(["node", f"tests/{suite}.cjs"], cwd=ROOT, check=True,
                       env={**os.environ, "TEST_BASE": base})


if __name__ == "__main__":
    if os.getenv("TEST_BASE"):
        run(os.environ["TEST_BASE"])
    else:
        with server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as http:
            server.PORT = http.server_port
            threading.Thread(target=http.serve_forever, daemon=True).start()
            try:
                run(f"http://127.0.0.1:{server.PORT}")
            finally:
                http.shutdown()
