#!/usr/bin/env python3
"""Maschine+ assistant — a local web UI over the unit's MCP server.

    python3 server.py                 # http://127.0.0.1:8791
    MACHINE_MCP=http://<unit-ip>:3019/mcp python3 server.py

Stdlib only. The browser talks to this process; this process talks JSON-RPC
to the Maschine+ (http://maschine-plus.local:3019/mcp, no auth).
"""
import argparse
import json
import os
import sys
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
MCP_URL = os.environ.get("MASCHINE_MCP", "http://maschine-plus.local:3019/mcp")


class MCP:
    """Minimal MCP client: one session, re-initialised when the unit drops it."""

    def __init__(self, url):
        self.url = url
        self.sid = None
        self.lock = threading.Lock()

    def _post(self, payload, timeout=60):
        headers = {"Content-Type": "application/json",
                   "Accept": "application/json, text/event-stream"}
        if self.sid:
            headers["Mcp-Session-Id"] = self.sid
        req = urllib.request.Request(self.url, data=json.dumps(payload).encode(), headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as r:
            sid = r.headers.get("Mcp-Session-Id")
            if sid:
                self.sid = sid
            raw = r.read().decode()
        if raw.lstrip().startswith("{"):
            return json.loads(raw)
        for line in raw.splitlines():          # SSE framing
            if line.startswith("data:"):
                return json.loads(line[5:].strip())
        raise RuntimeError("unparseable MCP response: " + raw[:300])

    def _init(self):
        self.sid = None
        self._post({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
            "protocolVersion": "2025-03-26", "capabilities": {},
            "clientInfo": {"name": "maschine-assistant", "version": "0.1"}}}, timeout=15)

    def _call(self, tool, args, timeout):
        if not self.sid:
            self._init()
        payload = {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                   "params": {"name": tool, "arguments": args or {}}}
        d = self._post(payload, timeout=timeout)
        if "error" in d:
            raise RuntimeError(d["error"])
        res = d["result"]
        if res.get("isError"):
            raise RuntimeError(res["content"][0]["text"][:500])
        if res.get("structuredContent") is not None:
            return res["structuredContent"]
        return json.loads(res["content"][0]["text"]) if res.get("content") else None

    def call(self, tool, args=None, timeout=60):
        with self.lock:
            try:
                return self._call(tool, args, timeout)
            except urllib.error.HTTPError as e:
                if e.code not in (400, 404, 410):
                    raise
            self._init()                      # stale session — retry once
            return self._call(tool, args, timeout)

    def tools(self):
        with self.lock:
            if not self.sid:
                self._init()
            d = self._post({"jsonrpc": "2.0", "id": 3, "method": "tools/list", "params": {}})
        return d["result"]["tools"]


MCP_CLIENT = MCP(MCP_URL)


class Handler(BaseHTTPRequestHandler):
    server_version = "maschine-assistant/0.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            with open(os.path.join(HERE, "index.html"), "rb") as f:
                return self._send(200, f.read(), "text/html; charset=utf-8")
        if path == "/chords.json":
            with open(os.path.join(HERE, "chords.json"), "rb") as f:
                return self._send(200, f.read(), "application/json")
        if path == "/api/modules":
            try:
                with open(os.path.join(HERE, "tools", "modules.json"), "r", encoding="utf-8") as f:
                    mods = json.load(f).get("modules", [])
                mods = [m for m in mods if not m.get("platforms") or sys.platform in m["platforms"]]
                return self._send(200, {"modules": mods})
            except Exception as e:
                return self._send(500, {"ok": False, "error": str(e)[:300]})
        if path == "/api/health":
            try:
                info = MCP_CLIENT.call("get_app_info", {}, timeout=6)
                return self._send(200, {"ok": True, "url": MCP_URL, "app": info})
            except Exception as e:
                return self._send(200, {"ok": False, "url": MCP_URL, "error": str(e)[:300]})
        if path == "/api/tools":
            try:
                ts = MCP_CLIENT.tools()
                return self._send(200, {"ok": True, "tools": [
                    {"name": t["name"], "description": t.get("description", ""),
                     "inputSchema": t.get("inputSchema", {})} for t in ts]})
            except Exception as e:
                return self._send(502, {"ok": False, "error": str(e)[:300]})
        return self._send(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        path = self.path.split("?")[0]
        if path != "/api/call":
            return self._send(404, {"ok": False, "error": "not found"})
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
        except Exception as e:
            return self._send(400, {"ok": False, "error": f"bad json: {e}"})
        tool = body.get("tool")
        if not tool:
            return self._send(400, {"ok": False, "error": "missing tool"})
        try:
            result = MCP_CLIENT.call(tool, body.get("args") or {}, timeout=body.get("timeout") or 60)
            return self._send(200, {"ok": True, "result": result})
        except Exception as e:
            return self._send(502, {"ok": False, "error": str(e)[:500]})


def main():
    global MCP_URL, MCP_CLIENT
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8791")))
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--mcp", default=MCP_URL)
    a = ap.parse_args()
    MCP_URL = a.mcp
    MCP_CLIENT = MCP(MCP_URL)
    print(f"maschine-assistant  ->  http://{a.host}:{a.port}   (MCP: {MCP_URL})", flush=True)
    ThreadingHTTPServer((a.host, a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
