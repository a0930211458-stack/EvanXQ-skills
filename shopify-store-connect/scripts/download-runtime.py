"""Optional verified-TLS downloader for official Node artifacts; no third-party packages."""
import sys
import time
import urllib.request
from urllib.parse import urlsplit


class RejectRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Redirect blocked")


def download(url, destination):
    deadline = time.monotonic() + 60
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or parsed.hostname != "nodejs.org"
            or parsed.username or parsed.password or parsed.port or parsed.query or parsed.fragment
            or not parsed.path.startswith("/dist/latest-v24.x/")):
        raise ValueError("Unexpected artifact URL")
    opener = urllib.request.build_opener(RejectRedirect)
    with opener.open(url, timeout=30) as response:
        if response.status != 200:
            raise ValueError("Unexpected HTTP status")
        count = 0
        with open(destination, "wb") as output:
            while True:
                if time.monotonic() > deadline:
                    raise TimeoutError("Download deadline exceeded")
                chunk = response.read1(256 * 1024)
                if not chunk:
                    break
                count += len(chunk)
                if count > 100 * 1024 * 1024:
                    raise ValueError("Artifact size exceeds limit")
                output.write(chunk)


if __name__ == "__main__":
    try:
        if len(sys.argv) != 3:
            raise ValueError("Arguments required")
        download(sys.argv[1], sys.argv[2])
    except Exception:
        print("Official runtime download failed; no TLS checks were disabled.", file=sys.stderr)
        sys.exit(1)
