"""
Deploy-time check that the Digital Expert model is reachable and can call tools.

Runs as an AMP job before the application starts. It exits non-zero, and so stops the
deployment, when the settings are missing or the endpoint does not answer. A model that
answers but never calls tools is reported as a warning: the app then falls back to its
built-in answers for most questions.
"""

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

try:
    HERE = Path(__file__).resolve().parent
except NameError:
    HERE = Path(os.environ.get("AMP_ROOT", "/home/cdsw")) / "amp"
sys.path.insert(0, str(HERE))

import server  # noqa: E402

PING_TOOL = {
    "type": "function",
    "function": {
        "name": "count_active_incidents",
        "description": "Returns the number of active grid incidents right now.",
        "parameters": {"type": "object", "properties": {}, "required": []},
    },
}


def call(c, messages, tools=None):
    """Returns (content, tool_call_names), accepting a JSON reply or a server-sent event stream."""
    req = server.upstream_request(c, messages, tools, stream=False, max_tokens=200)
    with urllib.request.urlopen(req, timeout=60, context=server.ssl_context()) as r:
        if "event-stream" not in (r.headers.get("content-type") or ""):
            message = (json.loads(r.read()).get("choices") or [{}])[0].get("message") or {}
            return message.get("content") or "", [t.get("function", {}).get("name") for t in message.get("tool_calls") or []]
        content, names = "", {}
        for raw in r:
            line = raw.decode(errors="replace").strip()
            if not line.startswith("data:") or line[5:].strip() == "[DONE]":
                continue
            delta = (json.loads(line[5:]).get("choices") or [{}])[0].get("delta") or {}
            content += delta.get("content") or ""
            for t in delta.get("tool_calls") or []:
                names[t.get("index", 0)] = names.get(t.get("index", 0), "") + (t.get("function", {}).get("name") or "")
        return content, list(names.values())


def run():
    c = server.config()
    missing = [n for n, v in (("EXPERT_BASE_URL", c["base"]), ("EXPERT_MODEL", c["model"])) if not v]
    if not c["key"]:
        missing.append("EXPERT_API_KEY" + (" (auto: no token found at /tmp/jwt)" if c["auto"] else ""))
    if missing:
        print("Missing settings: " + ", ".join(missing))
        print("Set them in Project Settings > Advanced (environment variables), then re-run this job.")
        return 1

    print(f"Endpoint: {server.completions_url(c)}")
    print(f"Model:    {c['model']}")
    print(f"Auth:     {'api-key header (Azure)' if c['azure'] else 'Bearer token'}{' from /tmp/jwt' if c['auto'] else ''}")

    try:
        text, _ = call(c, [{"role": "user", "content": "Reply with the single word OK."}])
        print(f"Chat:     OK ({text.strip()[:40]!r})")
    except urllib.error.HTTPError as e:
        detail = e.read()[:300].decode(errors="replace")
        print(f"Chat:     FAILED, endpoint returned {e.code}: {detail}")
        if e.code in (401, 403):
            print("Check EXPERT_API_KEY. With 'auto', the workload token may not be allowed to call this endpoint.")
        if e.code == 404:
            print("Check EXPERT_BASE_URL ends in /v1 and EXPERT_MODEL is the endpoint's model id.")
        return 1
    except (urllib.error.URLError, OSError) as e:
        print(f"Chat:     FAILED, endpoint unreachable: {getattr(e, 'reason', e)}")
        print("If the endpoint uses a private CA, set EXPERT_CA_BUNDLE to the CA file path.")
        return 1
    except ValueError:
        print("Chat:     FAILED, the endpoint did not return an OpenAI-compatible chat completion.")
        print("Check EXPERT_BASE_URL points at the endpoint's /v1 path.")
        return 1

    try:
        _, calls = call(c, [{"role": "user", "content": "How many active incidents are there right now? Use the tool."}], [PING_TOOL])
        if calls:
            print(f"Tools:    OK (called {calls[0]})")
        else:
            print("Tools:    WARNING, the model answered without calling the tool. Pick a model with tool calling for full Digital Expert answers.")
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"Tools:    WARNING, tool-calling request failed ({getattr(e, 'code', '')} {getattr(e, 'reason', e)}). The endpoint may not support tools.")

    print("Model check passed.")
    return 0


code = run()
if code:
    sys.exit(code)
