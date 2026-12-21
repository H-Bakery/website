#!/usr/bin/env python3
"""Attrappen für die VM-Tests (deploy/tests/run-tests.sh). Nur Standardbibliothek, nur 127.0.0.1.

  vm_stubs.py backend <port>             App der VM: antwortet auf alles mit JSON und echot Kopfzeilen und
                                          Körpergröße; setzt absichtlich Access-Control-Allow-Origin: *,
                                          damit der Test sieht, dass Caddy es entfernt
  vm_stubs.py gesund <port> <sandbox>    /gesund wie die App: 200 {"ok":true}, wenn der Dienst "läuft"
                                          (Datei <sandbox>/running) und das aktive Release (<sandbox>/opt/current/vm.js)
                                          das Wort GRUEN enthält; sonst 500
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Backend(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _antwort(self):
        laenge = int(self.headers.get("Content-Length") or 0)
        gelesen = 0
        while gelesen < laenge:
            teil = self.rfile.read(min(65536, laenge - gelesen))
            if not teil:
                break
            gelesen += len(teil)
        koerper = json.dumps(
            {"ok": True, "pfad": self.path, "gelesen": gelesen, "kopf": {k.lower(): v for k, v in self.headers.items()}}
        ).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(koerper)))
        # Die echte App setzt kein CORS; hier absichtlich, um das Entfernen durch Caddy zu prüfen.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Credentials", "true")
        self.end_headers()
        self.wfile.write(koerper)

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = _antwort

    def log_message(self, *args):
        pass


class Gesund(BaseHTTPRequestHandler):
    sandbox = ""

    def do_GET(self):
        lauft = os.path.exists(os.path.join(self.sandbox, "running"))
        try:
            with open(os.path.join(self.sandbox, "opt", "current", "vm.js")) as f:
                gruen = "GRUEN" in f.read()
        except OSError:
            gruen = False
        gut = self.path == "/gesund" and lauft and gruen
        koerper = b'{"ok":true}' if gut else b'{"ok":false}'
        self.send_response(200 if gut else 500)
        self.send_header("Content-Length", str(len(koerper)))
        self.end_headers()
        self.wfile.write(koerper)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    art, port = sys.argv[1], int(sys.argv[2])
    if art == "backend":
        handler = Backend
    else:
        Gesund.sandbox = sys.argv[3]
        handler = Gesund
    ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
