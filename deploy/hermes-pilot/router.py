"""Translate private Hermes text chats to the metered Dockbench API."""

import hashlib
import json
import os
import secrets
import sys
import tempfile
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

API = "https://dockbench.endpx.workers.dev/v1"
CREDENTIALS = Path("/run/dockbench-router/credentials.json")
HOST_CREDENTIALS = Path("/opt/dockbench-hermes/router-credentials/credentials.json")
MAX_PROMPT = 1024
MAX_REQUEST = 1024 * 1024
MAX_RESPONSE = 256 * 1024
REQUEST_NAMESPACE = secrets.token_hex(16)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


UPSTREAM = build_opener(NoRedirect())


def text_prompt(messages):
    """Fit the newest complete text turns into one Dockbench user prompt."""
    if not isinstance(messages, list) or not messages:
        raise ValueError("A conversation is required.")
    turns = []
    for message in messages:
        if not isinstance(message, dict):
            raise ValueError("Only text messages are supported.")
        role = message.get("role")
        if role in ("system", "developer"):
            continue
        if role not in ("user", "assistant") or not isinstance(message.get("content"), str):
            raise ValueError("Only text messages are supported.")
        turns.append((role, message["content"].strip()))
    if not turns or turns[-1][0] != "user" or not turns[-1][1]:
        raise ValueError("The last message must be a nonempty user prompt.")

    current = turns[-1][1]
    if len(current.encode()) > MAX_PROMPT:
        raise ValueError("Dockbench accepts up to 1,024 UTF-8 bytes per prompt.")

    turns = turns[:-1]
    prefix = "Conversation history:\n"
    suffix = "\n\nContinue the conversation. Latest user message:\n" + current
    selected = []
    while len(turns) >= 2:
        user, assistant = turns[-2:]
        if user[0] != "user" or assistant[0] != "assistant":
            break
        pair = "User: " + user[1] + "\nAssistant: " + assistant[1]
        candidate = [pair, *selected]
        if len((prefix + "\n".join(candidate) + suffix).encode()) > MAX_PROMPT:
            break
        selected = candidate
        turns = turns[:-2]
    return prefix + "\n".join(selected) + suffix if selected else current


def validate_credentials(config):
    fields = ("api_key", "privy_access_token", "model")
    if not isinstance(config, dict) or any(
        not isinstance(config.get(field), str) or not config[field].strip() for field in fields
    ):
        raise ValueError("Dockbench credentials are incomplete.")
    if any("\r" in config[field] or "\n" in config[field] for field in fields):
        raise ValueError("Dockbench credentials are malformed.")
    if config["model"] not in ("granite", "qwen-coder"):
        raise ValueError("Model is not enabled for this pilot.")
    return config


def load_credentials():
    return validate_credentials(json.loads(CREDENTIALS.read_text(encoding="utf-8")))


def write_credentials():
    raw = sys.stdin.buffer.read(16385)
    if len(raw) > 16384:
        raise ValueError("Credential is too large.")
    save_credentials(json.loads(raw))


def save_credentials(config):
    data = validate_credentials(config)
    path = HOST_CREDENTIALS
    path.parent.mkdir(mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        try:
            json.dump(data, handle)
            handle.flush()
            os.fsync(handle.fileno())
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


class Bridge(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(85)

    def log_message(self, *_args):
        pass

    def send_json(self, status, body):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def problem(self, status, message, code):
        self.send_json(status, {"error": {"message": message, "type": "dockbench_error", "code": code}})

    def do_GET(self):
        if self.path != "/v1/models":
            self.problem(404, "Unknown Dockbench bridge route.", "not_found")
            return
        try:
            config = load_credentials()
        except (OSError, ValueError):
            self.problem(503, "Configure the Dockbench Router credentials on the pilot host.", "not_configured")
            return
        self.send_json(200, {"object": "list", "data": [{"object": "model", "id": config["model"], "owned_by": "dockbench"}]})

    def do_POST(self):
        if self.path != "/v1/chat/completions":
            self.problem(404, "Unknown Dockbench bridge route.", "not_found")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_REQUEST or self.headers.get("Transfer-Encoding"):
                raise ValueError("Invalid request size.")
            if self.headers.get_content_type() != "application/json":
                raise ValueError("Send application/json.")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict) or payload.get("stream") is True:
                raise ValueError("The Dockbench bridge requires non-streaming text chat.")
            if payload.get("tool_choice") not in (None, "none", "auto"):
                raise ValueError("The Dockbench bridge does not run model tool calls.")
            prompt = text_prompt(payload.get("messages"))
        except (OSError, ValueError) as error:
            self.problem(400, str(error), "invalid_request")
            return

        try:
            config = load_credentials()
        except (OSError, ValueError):
            self.problem(503, "Configure the Dockbench Router credentials on the pilot host.", "not_configured")
            return
        if payload.get("model") != config["model"]:
            self.problem(404, "Select the model configured for the Dockbench pilot.", "model_not_found")
            return

        body = json.dumps({"model": config["model"], "messages": [{"role": "user", "content": prompt}]}).encode()
        key = hashlib.sha256(REQUEST_NAMESPACE.encode() + body).hexdigest()
        request = Request(
            API + "/chat/completions",
            data=body,
            headers={
                "Content-Type": "application/json",
                "User-Agent": "Dockbench-Hermes/1.0",
                "Authorization": "Bearer " + config["api_key"],
                "Dockbench-Privy-Token": config["privy_access_token"],
                "Dockbench-Payment": "stellar-testnet-mockusdc",
                "Idempotency-Key": key,
            },
            method="POST",
        )
        try:
            with UPSTREAM.open(request, timeout=75) as response:
                raw = response.read(MAX_RESPONSE + 1)
            if len(raw) > MAX_RESPONSE:
                raise ValueError("Dockbench response is too large.")
            result = json.loads(raw)
            if not isinstance(result, dict) or not result.get("choices"):
                raise ValueError("Dockbench did not return a completion.")
        except HTTPError as error:
            try:
                details = json.loads(error.read(8192))
                code = details.get("error", {}).get("code")
            except (ValueError, AttributeError):
                code = None
            status = error.code if 400 <= error.code < 500 else 502
            message = (
                "Refresh the Privy access token and verify the scoped Dockbench key."
                if status in (401, 403)
                else "Check the Dockbench Testnet payment session and AI Router availability."
            )
            self.problem(status, message, code if isinstance(code, str) and code.isidentifier() else "dockbench_upstream")
            return
        except (OSError, URLError, ValueError):
            self.problem(502, "Dockbench did not return a confirmed completion.", "dockbench_unconfirmed")
            return
        self.send_json(HTTPStatus.OK, result)


if __name__ == "__main__":
    if sys.argv[1:] == ["--write-credentials"]:
        write_credentials()
    else:
        ThreadingHTTPServer(("127.0.0.1", 8787), Bridge).serve_forever()
