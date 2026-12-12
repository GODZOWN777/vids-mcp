#!/usr/bin/env python3
"""Serve Joe's Music Stand from this Mac so the iPad can open it.

Run:   python3 serve.py          (or double-click "Start Music Stand Server.command")
Then on the iPad, open Safari at the address this prints, and use
Share > Add to Home Screen. Stop the server with Control-C.
"""
import http.server
import os
import socket
import subprocess
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
APP_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app")


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map)
    extensions_map.update({
        ".appcache": "text/cache-manifest",
        ".html": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".txt": "text/plain; charset=utf-8",
        ".json": "application/json; charset=utf-8",
    })

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=APP_DIR, **kwargs)

    def end_headers(self):
        # Let the iPad's offline cache decide; always check for fresh files.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def addresses():
    found = []
    try:
        name = subprocess.check_output(["scutil", "--get", "LocalHostName"], text=True).strip()
        if name:
            found.append(name + ".local")
    except Exception:
        pass
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        found.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    return found or ["localhost"]


def main():
    server = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print("Joe's Music Stand is being served. On the iPad, open Safari and go to:")
    for a in addresses():
        print("    http://%s:%d/" % (a, PORT))
    print("(The first address keeps working even if the Mac's IP changes. Use the same one every time.)")
    print("Press Control-C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
