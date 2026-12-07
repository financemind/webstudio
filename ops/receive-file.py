#!/usr/bin/env python3
"""Receive one file over HTTP PUT on 127.0.0.1:8765, then exit.

Copies a backup onto the box through an SSM port forward (ops/RESTORE.md):
  on the box:  timeout 900 python3 ops/receive-file.py /home/ubuntu/velvic-backup.tar.gz
  on the Mac:  curl -fT velvic-backup.tar.gz http://127.0.0.1:58765/
"""
import http.server
import os
import sys

os.umask(0o077)
dest = sys.argv[1]


class Handler(http.server.BaseHTTPRequestHandler):
    def do_PUT(self):
        left = int(self.headers.get("Content-Length", "0"))
        with open(dest, "wb") as f:
            while left > 0:
                chunk = self.rfile.read(min(left, 1 << 20))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
        self.send_response(201 if left == 0 else 400)
        self.end_headers()
        self.server.done = left == 0


server = http.server.HTTPServer(("127.0.0.1", 8765), Handler)
server.done = False
while not server.done:
    server.handle_request()
print(f"Received {dest} ({os.path.getsize(dest)} bytes)")
