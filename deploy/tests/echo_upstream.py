"""Echo-Ziel für den Relay-Test in deploy/tests/run-tests.sh (Tunnel-Ausgang der Box).

    python3 echo_upstream.py PORT LOGFILE

Antwortet auf jede Anfrage mit einer Zeile
    UP <Methode> <rohes Ziel> xff=<X-Forwarded-For> <weitere Kopfzeilen> body=<Bytes>
und hängt dieselbe Zeile an LOGFILE an (so lässt sich prüfen, dass eine Anfrage
NICHT durchkam). Liest auch Körper mit Transfer-Encoding: chunked. Lauscht nur
auf 127.0.0.1.
"""

import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = int(sys.argv[1])
LOGFILE = sys.argv[2]
# Kopfzeilen, die der Relay entfernen muss; fehlende zeigt die Zeile als "-".
WATCH = ["Cf-Connecting-Ip", "Cf-Ray", "Tailscale-Funnel-Request", "Tailscale-User-Login", "Forwarded", "X-Real-Ip"]


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _body_len(self):
        if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
            total = 0
            while True:
                size = int(self.rfile.readline().strip().split(b";")[0] or b"0", 16)
                if size == 0:
                    self.rfile.readline()
                    return total
                total += len(self.rfile.read(size))
                self.rfile.readline()
        length = int(self.headers.get("Content-Length") or 0)
        return len(self.rfile.read(length)) if length else 0

    def _answer(self):
        n = self._body_len()
        hdr = " ".join(f"{k}={self.headers.get(k) or '-'}" for k in WATCH)
        line = f"UP {self.command} {self.path} xff={self.headers.get('X-Forwarded-For') or '-'} {hdr} body={n}"
        with open(LOGFILE, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")
        data = line.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = _answer  # noqa: N815

    def log_message(self, *args):
        pass


HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
