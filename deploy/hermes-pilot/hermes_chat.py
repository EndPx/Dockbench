"""Read the private pilot's Hermes history and submit a text-only turn."""

import hashlib
import json
import re
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path

from router import HOST_CREDENTIALS, save_credentials, validate_credentials

ROOT = Path("/opt/dockbench-hermes")
VOLUME = "dockbench-hermes-pilot-data"
COMPOSE = ROOT / "repo/deploy/hermes-pilot"
DOCKER = "/usr/bin/docker"
DC = [DOCKER, "compose", "--project-name", "dockbench-hermes-pilot",
      "-f", str(COMPOSE / "compose.yaml"), "-f", str(COMPOSE / "compose.router.yaml")]
SESSION_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}")
REQUEST_ID = re.compile(r"[0-9a-f-]{36}")
VISIBLE = "source IN ('cli','oneshot','dockbench-apps') AND hidden=0 AND archived=0"
PAGE_SIZE = 25


class Failure(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def session_db():
    volume = subprocess.check_output(
        [DOCKER, "volume", "inspect", VOLUME], text=True, timeout=5
    )
    data = json.loads(volume)[0]
    if data["Labels"].get("io.dockbench.managed-hermes") != "pilot":
        raise Failure(503, "Hermes storage is unavailable.")
    path = Path(data["Mountpoint"]) / "state.db"
    if not path.is_file():
        return None
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=4)
    db.row_factory = sqlite3.Row
    return db


def history(db, session_id, before):
    if db is None:
        if session_id:
            raise Failure(404, "Hermes conversation not found.")
        return {"sessions": []}
    if not session_id:
        rows = db.execute(
            f"""SELECT s.id, COALESCE(NULLIF(s.title,''), (
                    SELECT substr(m.content,1,100) FROM messages m
                    WHERE m.session_id=s.id AND m.role='user' AND typeof(m.content)='text'
                    ORDER BY m.id LIMIT 1), 'Conversation') AS title,
                    coalesce(s.last_activity_at,s.started_at) AS updatedAt
                FROM sessions s WHERE {VISIBLE} AND s.message_count>0
                ORDER BY updatedAt DESC, s.id DESC LIMIT 60"""
        ).fetchall()
        return {"sessions": [dict(row) for row in rows]}
    if db.execute(f"SELECT 1 FROM sessions WHERE id=? AND {VISIBLE}", (session_id,)).fetchone() is None:
        raise Failure(404, "Hermes conversation not found.")
    rows = db.execute(
        """SELECT id, role, substr(content,1,8000) AS content FROM messages
           WHERE session_id=? AND role IN ('user','assistant') AND coalesce(observed,0)=0
             AND typeof(content)='text' AND content<>'' AND (?=0 OR id<?)
           ORDER BY id DESC LIMIT ?""", (session_id, before, before, PAGE_SIZE + 1)
    ).fetchall()
    messages = [dict(row) for row in reversed(rows[:PAGE_SIZE])]
    return {"messages": messages, "before": messages[0]["id"] if len(rows) > PAGE_SIZE else 0}


def send(db, session_id, payload):
    prompt = payload.get("text", "")
    request_id = payload.get("requestId", "")
    token = payload.get("privyAccessToken", "")
    if (not isinstance(prompt, str) or not prompt.strip() or len(prompt.encode()) > 1024
            or not isinstance(request_id, str) or not REQUEST_ID.fullmatch(request_id)
            or not isinstance(token, str) or not token or len(token) > 8192
            or any(c.isspace() for c in token)):
        raise Failure(400, "Send a text message up to 1,024 UTF-8 bytes with a current Privy session.")
    if session_id:
        history(db, session_id, 0)

    services = subprocess.check_output(DC + ["ps", "--status", "running", "--services"], text=True, timeout=10)
    if not {"hermes", "router"}.issubset(services.split()):
        raise Failure(409, "Connect AI Router and deploy Hermes before sending a message.")
    try:
        credentials = validate_credentials(json.loads(HOST_CREDENTIALS.read_text(encoding="utf-8")))
    except (ValueError, OSError):
        raise Failure(409, "Use AI Router connection in Apps before sending a message.") from None

    identity = hashlib.sha256(json.dumps([session_id, prompt], ensure_ascii=False).encode()).hexdigest()
    with closing(sqlite3.connect(ROOT / "chat-requests.sqlite")) as ledger:
        ledger.execute("CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, identity TEXT, session TEXT)")
        previous = ledger.execute("SELECT identity, session FROM requests WHERE id=?", (request_id,)).fetchone()
        if previous is not None:
            if previous[0] != identity:
                raise Failure(409, "This request already belongs to a different message.")
            if previous[1]:
                return {"id": previous[1]}
            raise Failure(409, "This message was already submitted. Refresh history to check for a reply.")
        save_credentials({**credentials, "privy_access_token": token})
        ledger.execute("INSERT INTO requests VALUES (?, ?, NULL)", (request_id, identity))
        ledger.commit()
        cli = DC + ["exec", "-T", "hermes", "hermes", "chat", "--query-file", "-",
                    "--oneshot", "--format", "stream-json", "--toolsets", "", "--ignore-rules",
                    "--source", "dockbench-apps", "--provider", "custom", "--model", credentials["model"],
                    "--base-url", "http://127.0.0.1:8787/v1"]
        if session_id:
            cli += ["--resume", session_id]
        result = subprocess.run(cli, input=prompt, capture_output=True, text=True, timeout=55)
        events = (json.loads(line) for line in result.stdout.splitlines() if line.startswith("{"))
        final = next((event for event in events if event.get("type") == "result"), {})
        new_session = final.get("session_id") or ""
        if (result.returncode or final.get("exit_code") != 0 or not final.get("text")
                or not SESSION_ID.fullmatch(new_session)):
            raise Failure(502, "Hermes did not confirm a reply. Check the AI channel and refresh history.")
        ledger.execute("UPDATE requests SET session=? WHERE id=?", (new_session, request_id))
        ledger.commit()
        return {"id": new_session}


def main(action):
    raw = sys.stdin.buffer.read(16385)
    payload = json.loads(raw)
    if not isinstance(payload, dict) or len(raw) > 16384:
        raise Failure(400, "Invalid Hermes request.")
    session = payload.get("id", "")
    before = payload.get("before", 0)
    if (not isinstance(session, str) or (session and not SESSION_ID.fullmatch(session))
            or type(before) is not int or not 0 <= before <= 2**53 - 1):
        raise Failure(400, "Invalid Hermes session or history cursor.")
    db = session_db()
    try:
        data = history(db, session, before) if action == "history" else send(db, session, payload)
    finally:
        if db is not None:
            db.close()
    return {"status": 200, "data": data}


if __name__ == "__main__":
    try:
        result = main(sys.argv[1])
    except Failure as error:
        result = {"status": error.status, "error": str(error)}
    except subprocess.TimeoutExpired:
        result = {"status": 504, "error": "Hermes is taking longer than expected. Refresh history before sending again."}
    except (OSError, ValueError, KeyError, sqlite3.Error, subprocess.SubprocessError):
        result = {"status": 503, "error": "Hermes could not complete the request. Refresh history before trying again."}
    print(json.dumps(result, ensure_ascii=False))
