"""Run with: python -m unittest discover -s amp"""

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import server

SSE = [b'data: {"choices":[{"delta":{"content":"Three "}}]}\n\n', b'data: {"choices":[{"delta":{"content":"incidents."}}]}\n\n', b"data: [DONE]\n\n"]


class FakeModel(BaseHTTPRequestHandler):
    last = {}
    status = 200

    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        FakeModel.last = {"path": self.path, "auth": self.headers.get("authorization"), "api_key": self.headers.get("api-key"), "body": body}
        if FakeModel.status != 200:
            self.send_response(FakeModel.status)
            self.end_headers()
            return
        self.send_response(200)
        if body.get("stream"):
            self.send_header("content-type", "text/event-stream")
            self.end_headers()
            for chunk in SSE:
                self.wfile.write(chunk)
                self.wfile.flush()
        else:
            data = json.dumps({"choices": [{"message": {"content": "OK"}}]}).encode()
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)


def serve(srv):
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{srv.server_address[1]}"


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = ThreadingHTTPServer(("127.0.0.1", 0), FakeModel)
        cls.model_url = serve(cls.model)
        cls.app = server.make_server(port=0)
        cls.app_url = serve(cls.app)

    @classmethod
    def tearDownClass(cls):
        cls.model.shutdown()
        cls.app.shutdown()

    def setUp(self):
        FakeModel.status = 200
        env = {"EXPERT_BASE_URL": self.model_url + "/v1", "EXPERT_MODEL": "test-model", "EXPERT_API_KEY": "secret-key", "EXPERT_PROVIDER": ""}
        self.env = mock.patch.dict(os.environ, env)
        self.env.start()

    def tearDown(self):
        self.env.stop()

    def get(self, path):
        with urllib.request.urlopen(self.app_url + path) as r:
            return r.status, r.headers, r.read()

    def post(self, body, raw=None):
        data = raw if raw is not None else json.dumps(body).encode()
        req = urllib.request.Request(self.app_url + "/api/expert", data=data, headers={"content-type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()

    def test_serves_the_app_with_cache_rules(self):
        status, headers, body = self.get("/")
        self.assertEqual(status, 200)
        self.assertIn(b'<div id="root">', body)
        self.assertEqual(headers["cache-control"], "no-cache")
        asset = next(p.name for p in (server.WWW / "assets").iterdir() if p.suffix == ".js")
        status, headers, _ = self.get(f"/assets/{asset}?v=1")
        self.assertEqual(headers["content-type"], "text/javascript")
        self.assertIn("immutable", headers["cache-control"])

    def test_reports_configuration_without_the_key(self):
        _, headers, body = self.get("/api/expert")
        self.assertEqual(json.loads(body), {"configured": True, "model": "test-model"})
        self.assertNotIn(b"secret", body)
        self.assertEqual(headers["cache-control"], "no-store")
        with mock.patch.dict(os.environ, {"EXPERT_MODEL": ""}):
            self.assertEqual(json.loads(self.get("/api/expert")[2]), {"configured": False, "model": None})

    def test_streams_the_completion_with_guard_and_bearer_auth(self):
        status, headers, body = self.post({"messages": [{"role": "user", "content": "How many incidents?"}], "tools": [{"type": "function"}] * 30, "stream": True})
        self.assertEqual(status, 200)
        self.assertEqual(headers["content-type"], "text/event-stream")
        self.assertEqual(body, b"".join(SSE))
        sent = FakeModel.last
        self.assertEqual(sent["path"], "/v1/chat/completions")
        self.assertEqual(sent["auth"], "Bearer secret-key")
        self.assertEqual(sent["body"]["messages"][0]["role"], "system")
        self.assertIn("Digital Expert", sent["body"]["messages"][0]["content"])
        self.assertEqual(len(sent["body"]["tools"]), server.MAX_TOOLS)
        self.assertEqual(sent["body"]["max_tokens"], server.ANSWER_TOKENS)

    def test_azure_uses_api_key_header_and_completion_token_limit(self):
        with mock.patch.dict(os.environ, {"EXPERT_PROVIDER": "azure"}):
            self.post({"messages": [{"role": "user", "content": "hi"}], "stream": False})
        self.assertEqual(FakeModel.last["api_key"], "secret-key")
        self.assertIsNone(FakeModel.last["auth"])
        self.assertIn("max_completion_tokens", FakeModel.last["body"])

    def test_auto_key_reads_the_workload_token_each_request(self):
        with tempfile.TemporaryDirectory() as d:
            jwt = Path(d) / "jwt"
            jwt.write_text(json.dumps({"access_token": "token-1"}))
            with mock.patch.object(server, "JWT_PATH", jwt), mock.patch.dict(os.environ, {"EXPERT_API_KEY": "auto"}):
                self.post({"messages": [{"role": "user", "content": "hi"}]})
                self.assertEqual(FakeModel.last["auth"], "Bearer token-1")
                jwt.write_text(json.dumps({"access_token": "token-2"}))
                self.post({"messages": [{"role": "user", "content": "hi"}]})
                self.assertEqual(FakeModel.last["auth"], "Bearer token-2")
                jwt.unlink()
                self.assertEqual(json.loads(self.get("/api/expert")[2])["configured"], False)

    def test_rejects_bad_requests(self):
        self.assertEqual(self.post(None, raw=b"not json")[0], 400)
        self.assertEqual(self.post({"messages": []})[0], 400)
        self.assertEqual(self.post({"messages": [{"role": "admin", "content": "x"}]})[0], 400)
        self.assertEqual(self.post({"messages": [{"role": "user", "content": "x" * 70_000}]})[0], 413)
        # An oversized body is refused before it is read, so the client may see the 413 or a closed socket.
        try:
            status = self.post({"messages": [{"role": "user", "content": "x"}]} | {"pad": "y" * 600_000})[0]
        except (urllib.error.URLError, ConnectionError):
            status = 413
        self.assertEqual(status, 413)

    def test_upstream_failures_become_502_without_details(self):
        FakeModel.status = 401
        status, _, body = self.post({"messages": [{"role": "user", "content": "hi"}]})
        self.assertEqual((status, json.loads(body)), (502, {"error": "Model endpoint returned 401"}))
        with mock.patch.dict(os.environ, {"EXPERT_BASE_URL": "http://127.0.0.1:9/v1"}):
            status, _, body = self.post({"messages": [{"role": "user", "content": "hi"}]})
        self.assertEqual((status, json.loads(body)), (502, {"error": "Model endpoint unreachable"}))

    def test_unconfigured_model_returns_503(self):
        with mock.patch.dict(os.environ, {"EXPERT_BASE_URL": ""}):
            self.assertEqual(self.post({"messages": [{"role": "user", "content": "hi"}]})[0], 503)


if __name__ == "__main__":
    unittest.main()
