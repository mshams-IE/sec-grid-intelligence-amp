"""
Serves the prebuilt Executive Grid Intelligence app and the Digital Expert model proxy.

Standard library only, so it runs on any Cloudera AI Python runtime without installs.

  GET  /api/expert  -> {"configured": bool, "model": str}
  POST /api/expert  -> streams the chat completion from the configured endpoint

Settings (environment variables):
  EXPERT_BASE_URL     OpenAI-compatible base URL ending in /v1 (Cloudera AI Inference, Azure OpenAI, ...)
  EXPERT_MODEL        Model id (Cloudera AI Inference) or deployment name (Azure)
  EXPERT_API_KEY      Token or key. "auto" reads the workload's CDP token from /tmp/jwt on every request.
  EXPERT_PROVIDER     Optional; "azure" forces Azure auth when the host is not *.openai.azure.com
  EXPERT_API_VERSION  Optional Azure api-version for the resource-root URL form
  EXPERT_CA_BUNDLE    Optional path to a CA bundle for endpoints signed by a private CA

The browser runs every tool against the governed snapshot; this proxy only relays chat messages.
"""

import json
import os
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    HERE = Path(__file__).resolve().parent
except NameError:  # Cloudera AI workbench kernels may run scripts without __file__
    HERE = Path(os.environ.get("AMP_ROOT", "/home/cdsw")) / "amp"

WWW = HERE / "www"
JWT_PATH = Path(os.environ.get("EXPERT_JWT_PATH", "/tmp/jwt"))

MAX_BODY = 512_000
MAX_MESSAGES = 40
MAX_CHARS = 60_000
MAX_TOOLS = 24
ANSWER_TOKENS = 1200
UPSTREAM_TIMEOUT = 90
DEFAULT_AZURE_API_VERSION = "2024-10-21"
ALLOWED_ROLES = {"system", "user", "assistant", "tool"}

GUARD = " ".join(
    [
        "Operate strictly as a Digital Expert for an electricity utility executive workspace.",
        "Decline anything unrelated to grid operations, outages, substations, customer impact, restoration planning or how this solution works.",
        "Never claim to operate equipment, switch, dispatch crews or contact customers.",
    ]
)


def is_azure_host(base):
    host = urllib.parse.urlparse(base).hostname or ""
    return host.endswith(".openai.azure.com") or host.endswith(".cognitiveservices.azure.com")


def read_jwt():
    try:
        return json.loads(JWT_PATH.read_text()).get("access_token", "").strip()
    except (OSError, ValueError):
        return ""


def config():
    base = os.environ.get("EXPERT_BASE_URL", "").strip().rstrip("/")
    model = os.environ.get("EXPERT_MODEL", "").strip()
    key = os.environ.get("EXPERT_API_KEY", "").strip()
    auto = key.lower() in ("", "auto", "jwt")
    if auto:
        key = read_jwt()
    azure = os.environ.get("EXPERT_PROVIDER", "").strip().lower() == "azure" or is_azure_host(base)
    return {"base": base, "model": model, "key": key, "auto": auto, "azure": azure, "configured": bool(base and model and key)}


def completions_url(c):
    if not c["azure"] or c["base"].endswith("/v1"):
        return c["base"] + "/chat/completions"
    root = c["base"][: -len("/openai")] if c["base"].endswith("/openai") else c["base"]
    version = urllib.parse.quote(os.environ.get("EXPERT_API_VERSION") or DEFAULT_AZURE_API_VERSION)
    return f"{root}/openai/deployments/{urllib.parse.quote(c['model'])}/chat/completions?api-version={version}"


def ssl_context():
    ca = os.environ.get("EXPERT_CA_BUNDLE", "").strip()
    return ssl.create_default_context(cafile=ca) if ca else ssl.create_default_context()


def upstream_request(c, messages, tools=None, stream=True, max_tokens=ANSWER_TOKENS):
    payload = {
        "model": c["model"],
        "messages": [{"role": "system", "content": GUARD}]
        + [{k: m.get(k) for k in ("role", "content", "tool_calls", "tool_call_id") if m.get(k) is not None or k == "content"} for m in messages],
        "temperature": 0.2,
        "stream": stream,
    }
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    # Azure rejects requests that set both limits; other OpenAI-compatible servers expect max_tokens.
    payload["max_completion_tokens" if c["azure"] else "max_tokens"] = max_tokens
    auth = {"api-key": c["key"]} if c["azure"] else {"authorization": f"Bearer {c['key']}"}
    return urllib.request.Request(
        completions_url(c),
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json", "accept": "text/event-stream, application/json", **auth},
        method="POST",
    )


def validate(body):
    messages = body.get("messages") if isinstance(body, dict) else None
    if not isinstance(messages, list) or not messages or len(messages) > MAX_MESSAGES:
        return None, None, (400, "Invalid messages")
    if len(json.dumps(messages)) > MAX_CHARS:
        return None, None, (413, "Request too large")
    for m in messages:
        if not isinstance(m, dict) or m.get("role") not in ALLOWED_ROLES or not (m.get("content") is None or isinstance(m.get("content"), str)):
            return None, None, (400, "Invalid message")
    tools = body.get("tools")
    tools = tools[:MAX_TOOLS] if isinstance(tools, list) else None
    return messages, tools, None


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".woff": "font/woff",
        ".woff2": "font/woff2",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
    }

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def is_api(self):
        return urllib.parse.urlparse(self.path).path.rstrip("/").endswith("/api/expert")

    def send_json(self, body, status=200):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self):
        if not self.is_api():
            path = urllib.parse.urlparse(self.path).path
            self.send_header("cache-control", "public, max-age=31536000, immutable" if "/assets/" in path else "no-cache")
        self.send_header("x-content-type-options", "nosniff")
        self.send_header("referrer-policy", "no-referrer")
        super().end_headers()

    def do_GET(self):
        if self.is_api():
            c = config()
            return self.send_json({"configured": c["configured"], "model": c["model"] if c["configured"] else None})
        return super().do_GET()

    def do_HEAD(self):
        if self.is_api():
            self.send_response(405)
            return self.end_headers()
        return super().do_HEAD()

    def do_POST(self):
        if not self.is_api():
            return self.send_json({"error": "Not found"}, 404)
        c = config()
        if not c["configured"]:
            return self.send_json({"error": "Expert model is not configured"}, 503)
        length = int(self.headers.get("content-length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self.send_json({"error": "Request too large" if length else "Invalid JSON"}, 413 if length else 400)
        try:
            body = json.loads(self.rfile.read(length))
        except ValueError:
            return self.send_json({"error": "Invalid JSON"}, 400)
        messages, tools, err = validate(body)
        if err:
            return self.send_json({"error": err[1]}, err[0])
        req = upstream_request(c, messages, tools, stream=body.get("stream") is not False)
        try:
            upstream = urllib.request.urlopen(req, timeout=UPSTREAM_TIMEOUT, context=ssl_context())
        except urllib.error.HTTPError as e:
            self.log_message("model endpoint returned %s", e.code)
            return self.send_json({"error": f"Model endpoint returned {e.code}"}, 502)
        except (urllib.error.URLError, OSError) as e:
            self.log_message("model endpoint unreachable: %s", getattr(e, "reason", e))
            return self.send_json({"error": "Model endpoint unreachable"}, 502)
        with upstream:
            self.send_response(200)
            self.send_header("content-type", upstream.headers.get("content-type") or "text/event-stream")
            self.send_header("cache-control", "no-store")
            self.send_header("x-accel-buffering", "no")
            self.end_headers()
            try:
                for line in upstream:
                    self.wfile.write(line)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass
        self.close_connection = True


def make_server(host="127.0.0.1", port=None):
    if not (WWW / "index.html").exists():
        raise SystemExit(f"No app build at {WWW}. Run scripts/build-www.sh first.")
    if port is None:
        port = os.environ.get("CDSW_APP_PORT") or os.environ.get("CDSW_READONLY_PORT") or 8100
    port = int(port)
    return ThreadingHTTPServer((host, port), partial(Handler, directory=str(WWW)))


def main():
    server = make_server()
    c = config()
    host, port = server.server_address[:2]
    state = f"model {c['model']} at {c['base']}" if c["configured"] else "expert model NOT configured (built-in engine only)"
    print(f"Executive Grid Intelligence on http://{host}:{port}/ ; {state}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
