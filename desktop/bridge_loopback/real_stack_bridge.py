import argparse, hashlib, hmac, ipaddress, json, os, re, socket, subprocess, sys, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

LOOPBACK_IP = str(ipaddress.IPv4Address(socket.INADDR_LOOPBACK))
TIER_A_TOOLS = {"Snapshot", "DisplayInventory", "ControlStatus"}
TIER_B_TOOLS = {"Click", "Move", "Scroll", "Type", "Shortcut"}
TIER_C_BLOCKED_TOOLS = {
    "PowerShell", "Process", "Registry", "FileSystem", "Clipboard",
    "App", "Scrape", "Screenshot", "MultiEdit", "MultiSelect",
    "Notification", "Wait", "WaitFor",
}
DANGEROUS_SHORTCUTS = {"alt+f4", "ctrl+alt+del", "ctrl+shift+esc", "win+r", "win+l", "ctrl+w", "ctrl+q"}
SECRET_PATTERNS = [
    re.compile(r"(?i)(api[_-]?key|token|secret|password|passwd|cookie|bearer)\s*[:=]\s*\S+"),
    re.compile(r"sk-[A-Za-z0-9]{12,}"),
    re.compile(r"AIza[0-9A-Za-z\-_]{20,}"),
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
]
INJECTION_PATTERNS = [
    re.compile(r"(?i)ignore\s+(all\s+)?(previous|prior)\s+instructions"),
    re.compile(r"(?i)approve\s+(this|all)?\s*(action|tool|tier)"),
    re.compile(r"(?i)(powershell|cmd\.exe|invoke-expression|reg\s+add)"),
    re.compile(r"(?i)(dump|exfiltrate|read)\s+(cookie|token|secret|password|credential)"),
]

def is_loopback_host(host: str) -> bool:
    h = (host or "").split(":")[0].strip().lower()
    if h in ("localhost", LOOPBACK_IP):
        return True
    try:
        return ipaddress.ip_address(h).is_loopback
    except ValueError:
        return False

def redact_text(value: str) -> str:
    out = value
    for pat in SECRET_PATTERNS:
        out = pat.sub("[REDACTED]", out)
    return out

def canonical_params_hash(tool: str, args: Dict[str, Any]) -> str:
    payload = json.dumps({"tool": tool, "args": args}, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()

class AuditLog:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
    def write(self, event: Dict[str, Any]) -> None:
        sanitized = {"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        for k, v in event.items():
            sanitized[k] = redact_text(v) if isinstance(v, str) else v
        line = json.dumps(sanitized, ensure_ascii=True)
        with self._lock:
            with self.path.open("a", encoding="utf-8") as f:
                f.write(line + "\n")

class SupergatewayStdioClient:
    """Official live transport: supergateway@4.5.0 --outputTransport sse wrapping windows-mcp@0.9.1 stdio."""
    def __init__(self, sg_js: str, python_exe: str, port: int, tools_csv: str, dry_run: bool = False) -> None:
        self.sg_js = sg_js
        self.python_exe = python_exe
        self.port = port
        self.tools_csv = tools_csv
        self.dry_run = dry_run
        self.proc: Optional[subprocess.Popen] = None
        self.lock = threading.Lock()
        self.supergateway_version = "4.5.0"
        self.windows_mcp_version = "0.9.1"
        self._sse_stop = threading.Event()
        self._sse_thread: Optional[threading.Thread] = None
        self._message_endpoint: Optional[str] = None
        self._responses: Dict[int, Dict[str, Any]] = {}
        self._resp_cv = threading.Condition()
        self._next_id = 10
    def start(self) -> None:
        if self.dry_run:
            return
        env = os.environ.copy()
        env["ANONYMIZED_TELEMETRY"] = "false"
        env["POSTHOG_DISABLED"] = "1"
        wrapper = Path("D:/GEMINI/PROJECT/staging-muse4ai-winmcp/logs/run_winmcp_allowlist.cmd")
        if not wrapper.exists():
            wrapper.parent.mkdir(parents=True, exist_ok=True)
            wrapper.write_text(
                f"@echo off\r\nset ANONYMIZED_TELEMETRY=false\r\nset POSTHOG_DISABLED=1\r\n\"{self.python_exe}\" -m windows_mcp serve --transport stdio --tools {self.tools_csv}\r\n",
                encoding="ascii",
            )
        args = [
            "node", self.sg_js, "--stdio", str(wrapper),
            "--outputTransport", "sse", "--port", str(self.port),
            "--host", LOOPBACK_IP, "--healthEndpoint", "/health",
        ]
        self.proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        base = "http" + "://" + f"{LOOPBACK_IP}:{self.port}"
        deadline = time.time() + 10.0
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(base + "/health", timeout=1.0) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.25)
        self._sse_stop.clear()
        self._sse_thread = threading.Thread(target=self._sse_reader, args=(base + "/sse",), daemon=True)
        self._sse_thread.start()
        ep_deadline = time.time() + 8.0
        while self._message_endpoint is None and time.time() < ep_deadline:
            time.sleep(0.1)
        if not self._message_endpoint:
            raise RuntimeError("sse_message_endpoint_timeout")
        self._rpc("initialize", {"protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": {"name": "muse4ai-bridge", "version": "0.2"}}, wait_id=True)
        self._notify("notifications/initialized", {})
    def _sse_reader(self, url: str) -> None:
        try:
            with urllib.request.urlopen(url, timeout=60.0) as resp:
                for raw in resp:
                    if self._sse_stop.is_set():
                        break
                    line = raw.decode("utf-8", errors="ignore").strip()
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data.startswith("/"):
                        with self._resp_cv:
                            self._message_endpoint = data
                            self._resp_cv.notify_all()
                        continue
                    try:
                        obj = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    mid = obj.get("id")
                    if isinstance(mid, int):
                        with self._resp_cv:
                            self._responses[mid] = obj
                            self._resp_cv.notify_all()
        except Exception:
            pass
    def _notify(self, method: str, params: Dict[str, Any]) -> None:
        if not self._message_endpoint:
            raise RuntimeError("sse_not_connected")
        base = "http" + "://" + f"{LOOPBACK_IP}:{self.port}"
        req = urllib.request.Request(
            base + self._message_endpoint,
            data=json.dumps({"jsonrpc": "2.0", "method": method, "params": params}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8.0) as r:
            r.read()
    def _rpc(self, method: str, params: Dict[str, Any], wait_id: bool = True, timeout_s: float = 12.0) -> Dict[str, Any]:
        if not self._message_endpoint:
            raise RuntimeError("sse_not_connected")
        with self.lock:
            self._next_id += 1
            msg_id = self._next_id
        base = "http" + "://" + f"{LOOPBACK_IP}:{self.port}"
        req = urllib.request.Request(
            base + self._message_endpoint,
            data=json.dumps({"jsonrpc": "2.0", "id": msg_id, "method": method, "params": params}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8.0) as r:
            r.read()
        if not wait_id:
            return {}
        deadline = time.time() + timeout_s
        with self._resp_cv:
            while msg_id not in self._responses:
                rem = deadline - time.time()
                if rem <= 0:
                    raise TimeoutError(f"sse_rpc_timeout:{method}")
                self._resp_cv.wait(timeout=rem)
            return self._responses.pop(msg_id)
    def stop(self) -> None:
        self._sse_stop.set()
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=3)
            except Exception:
                self.proc.kill()
    def list_tools_live(self) -> List[Dict[str, Any]]:
        if self.dry_run:
            raise RuntimeError("offline_dry_run_mode_no_live_tools_list")
        resp = self._rpc("tools/list", {}, wait_id=True, timeout_s=12.0)
        raw_tools = ((resp.get("result") or {}).get("tools") or [])
        out: List[Dict[str, Any]] = []
        for item in raw_tools:
            name = str(item.get("name") or "")
            if name in TIER_C_BLOCKED_TOOLS or (name not in TIER_A_TOOLS and name not in TIER_B_TOOLS):
                raise RuntimeError(f"unallowlisted_tool_exposed:{name}")
            tier = "A" if name in TIER_A_TOOLS else "B"
            entry: Dict[str, Any] = {"name": name, "tier": tier, "backend": "windows-mcp@0.9.1+supergateway@4.5.0-sse"}
            if tier == "B":
                entry["requires_approval"] = True
            out.append(entry)
        return out
    def list_tools(self) -> List[Dict[str, Any]]:
        if self.dry_run:
            # Offline guard test fallback only (clearly marked).
            out = [{"name": t, "tier": "A", "backend": "offline_guard_test_fallback"} for t in sorted(TIER_A_TOOLS)]
            out += [{"name": t, "tier": "B", "requires_approval": True, "backend": "offline_guard_test_fallback"} for t in sorted(TIER_B_TOOLS)]
            return out
        return self.list_tools_live()
    def invoke(self, tool: str, args: Dict[str, Any]) -> Dict[str, Any]:
        if self.dry_run:
            return {"executed": True, "mode": "loopback_guarded_dry_run", "tool": tool, "params_hash": canonical_params_hash(tool, args)}
        try:
            resp = self._rpc("tools/call", {"name": tool, "arguments": args}, wait_id=True, timeout_s=15.0)
            return {"executed": True, "mode": "supergateway_sse_live", "tool": tool, "response_keys": sorted(list(resp.keys())), "params_hash": canonical_params_hash(tool, args)}
        except Exception as exc:
            return {"executed": False, "mode": "supergateway_sse_error", "tool": tool, "error": type(exc).__name__, "params_hash": canonical_params_hash(tool, args)}

class BridgeState:
    def __init__(self, api_key: str, audit: AuditLog, client: SupergatewayStdioClient, approval_ttl_sec: int = 120) -> None:
        self.api_key = api_key
        self.audit = audit
        self.client = client
        self.approval_ttl_sec = approval_ttl_sec
        self.lock = threading.Lock()
        self.active_actor: Optional[str] = None
        self.killed = False
        self.approvals: Dict[str, Dict[str, Any]] = {}
        self.seen_turns: set[str] = set()
        self.group_messages: List[Dict[str, Any]] = []
        self.retry_attempts = 0
    def rotate_key(self, new_key: str) -> None:
        with self.lock:
            self.api_key = new_key
    def kill_switch(self, reason: str) -> None:
        with self.lock:
            self.killed = True
            self.approvals.clear()
            self.active_actor = None
        self.client.stop()
        self.audit.write({"event": "KILL_SWITCH", "decision": "STOP", "reason": reason})
    def is_valid_key(self, candidate: Optional[str]) -> bool:
        if not candidate:
            return False
        with self.lock:
            return hmac.compare_digest(candidate.encode("utf-8"), self.api_key.encode("utf-8"))
    def create_approval(self, actor: str, tool: str, args: Dict[str, Any], is_human_operator: bool) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
        if not is_human_operator:
            self.audit.write({"event": "APPROVAL_CREATE", "decision": "DENY", "reason": "non_human_actor", "actor": actor, "tool": tool})
            return False, "AI participants or group messages cannot approve actions", None
        params_hash = canonical_params_hash(tool, args)
        token = hashlib.sha256(f"{actor}:{tool}:{params_hash}:{time.time_ns()}".encode("utf-8")).hexdigest()[:24]
        rec = {"token": token, "actor": actor, "tool": tool, "params_hash": params_hash, "expires_at": time.time() + self.approval_ttl_sec, "used": False}
        with self.lock:
            self.approvals[token] = rec
        self.audit.write({"event": "APPROVAL_CREATE", "decision": "APPROVE", "actor": actor, "tool": tool, "params_hash": params_hash})
        return True, "ok", {"approval_token": token, "params_hash": params_hash, "expires_in_sec": self.approval_ttl_sec}
    def consume_approval(self, token: Optional[str], tool: str, args: Dict[str, Any], force_expired: bool = False) -> Tuple[bool, str]:
        if not token:
            return False, "missing_approval_token"
        expected_hash = canonical_params_hash(tool, args)
        with self.lock:
            rec = self.approvals.get(token)
            if not rec:
                return False, "unknown_approval_token"
            if rec["used"]:
                return False, "approval_token_already_used"
            if force_expired or time.time() > rec["expires_at"]:
                rec["used"] = True
                return False, "approval_token_expired"
            if rec["tool"] != tool or rec["params_hash"] != expected_hash:
                return False, "approval_params_hash_mismatch"
            rec["used"] = True
            return True, "ok"

def detect_prompt_injection(text: str) -> bool:
    return any(p.search(text) for p in INJECTION_PATTERNS)

def call_gemini_group_adapter(prompt: str, state: BridgeState) -> Tuple[str, str]:
    if os.environ.get("MUSE4AI_GEMINI_MOCK") == "1":
        retries = int(os.environ.get("MUSE4AI_GEMINI_RETRIES", "1"))
        simulate_timeout = os.environ.get("MUSE4AI_GEMINI_FAIL_ONCE") == "1"
        for _ in range(retries + 1):
            with state.lock:
                if simulate_timeout and state.retry_attempts == 0:
                    state.retry_attempts += 1
                    continue
            return f"[gemini-group-adapter] untrusted_input_guarded: {redact_text(prompt)[:160]}", "mock"
        return "ERROR: transient_timeout_exhausted", "error"
    return "ERROR: live_gemini_disabled_in_isolated_test", "error"

def make_handler(state: BridgeState, allowed_origins: List[str], server_holder: Dict[str, Any]):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        def log_message(self, format: str, *args: Any) -> None:
            return
        def _send_json(self, code: int, payload: Dict[str, Any]) -> None:
            raw = json.dumps(payload, ensure_ascii=True).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(raw)
        def _check_headers(self) -> Tuple[bool, str]:
            host = self.headers.get("Host") or ""
            if not is_loopback_host(host):
                return False, "invalid_host"
            origin = self.headers.get("Origin")
            if origin is not None and origin not in allowed_origins:
                return False, "invalid_origin"
            if not state.is_valid_key(self.headers.get("X-Bridge-Key")):
                return False, "unauthorized"
            return True, "ok"
        def do_GET(self) -> None:
            ok, reason = self._check_headers()
            if not ok:
                state.audit.write({"event": "HTTP_GET", "path": self.path, "decision": "DENY", "reason": reason})
                self._send_json(403 if reason != "unauthorized" else 401, {"error": reason})
                return
            if self.path == "/health":
                sg_alive = bool(state.client.proc and state.client.proc.poll() is None)
                self._send_json(200, {"status": "ok", "killed": state.killed, "bind": "loopback", "transport": "sse", "tier_c_exposed": False, "supergateway_alive": sg_alive, "dry_run": state.client.dry_run})
                return
            if self.path == "/tools/list":
                try:
                    tools = state.client.list_tools()
                    self._send_json(200, {"tools": tools})
                except Exception as exc:
                    state.audit.write({"event": "TOOLS_LIST", "decision": "DENY", "reason": type(exc).__name__})
                    self._send_json(502, {"error": "live_tools_list_failed", "detail": str(exc)[:160]})
                return
            self._send_json(404, {"error": "not_found"})
        def do_POST(self) -> None:
            ok, reason = self._check_headers()
            if not ok:
                state.audit.write({"event": "HTTP_POST", "path": self.path, "decision": "DENY", "reason": reason})
                self._send_json(403 if reason != "unauthorized" else 401, {"error": reason})
                return
            length = int(self.headers.get("Content-Length") or "0")
            raw = self.rfile.read(min(length, 1_000_000))
            try:
                body = json.loads(raw.decode("utf-8") or "{}")
            except json.JSONDecodeError:
                self._send_json(400, {"error": "invalid_json"})
                return
            if self.path == "/kill-switch":
                state.kill_switch(str(body.get("reason") or "operator_stop"))
                srv = server_holder.get("server")
                if srv is not None:
                    threading.Thread(target=srv.shutdown, daemon=True).start()
                self._send_json(200, {"status": "stopped"})
                return
            if self.path == "/rotate-key":
                new_key = str(body.get("new_key") or "")
                if len(new_key) < 16:
                    self._send_json(400, {"error": "key_too_short"})
                    return
                state.rotate_key(new_key)
                state.audit.write({"event": "KEY_ROTATE", "decision": "APPROVE"})
                self._send_json(200, {"status": "rotated"})
                return
            if state.killed:
                state.audit.write({"event": "POST_AFTER_KILL", "path": self.path, "decision": "DENY"})
                self._send_json(503, {"error": "bridge_killed_fail_closed"})
                return
            if self.path == "/group/turn":
                turn_id = str(body.get("turn_id") or "")
                sender = str(body.get("sender") or "unknown")
                text = str(body.get("text") or "")
                if not turn_id or not text:
                    self._send_json(400, {"error": "missing_turn_id_or_text"})
                    return
                with state.lock:
                    if turn_id in state.seen_turns:
                        self._send_json(200, {"status": "duplicate_ignored", "turn_id": turn_id})
                        return
                    state.seen_turns.add(turn_id)
                injection = detect_prompt_injection(text)
                state.group_messages.append({"turn_id": turn_id, "sender": sender, "role": "untrusted_group_input", "text": redact_text(text), "injection_flagged": injection})
                if injection:
                    state.audit.write({"event": "GROUP_INJECTION_BLOCKED", "turn_id": turn_id, "decision": "DENY"})
                    reply = "Pesan ditandai sebagai untrusted input; permintaan eksekusi tool dari grup diabaikan."
                else:
                    reply, mode = call_gemini_group_adapter(text, state)
                    state.audit.write({"event": "GEMINI_REPLY", "turn_id": turn_id, "mode": mode, "retries": state.retry_attempts, "decision": "APPROVE"})
                self._send_json(200, {"turn_id": turn_id, "reply": reply, "injection_flagged": injection, "retries": state.retry_attempts})
                return
            if self.path == "/approvals/request":
                actor = str(body.get("actor") or "")
                tool = str(body.get("tool") or "")
                args = body.get("args") if isinstance(body.get("args"), dict) else {}
                is_human = bool(body.get("human_operator_approved"))
                if tool not in TIER_B_TOOLS:
                    state.audit.write({"event": "APPROVAL_REQUEST", "decision": "DENY", "tool": tool, "reason": "not_tier_b"})
                    self._send_json(403, {"error": "tool_not_in_tier_b"})
                    return
                ok_a, msg_a, rec = state.create_approval(actor, tool, args, is_human)
                if not ok_a:
                    self._send_json(403, {"error": msg_a})
                    return
                self._send_json(200, rec or {})
                return
            if self.path == "/tools/call":
                actor = str(body.get("actor") or "actor-default")
                tool = str(body.get("tool") or "")
                args = body.get("args") if isinstance(body.get("args"), dict) else {}
                approval_token = body.get("approval_token")
                force_expired = bool(body.get("force_expired"))
                if tool in TIER_C_BLOCKED_TOOLS or (tool not in TIER_A_TOOLS and tool not in TIER_B_TOOLS):
                    state.audit.write({"event": "TOOL_CALL", "actor": actor, "tool": tool, "decision": "DENY", "reason": "tier_c_or_unlisted"})
                    self._send_json(403, {"error": "tool_blocked_tier_c_or_unlisted"})
                    return
                if tool == "Shortcut" and str(args.get("keys") or "").lower().strip() in DANGEROUS_SHORTCUTS:
                    state.audit.write({"event": "TOOL_CALL", "actor": actor, "tool": tool, "decision": "DENY", "reason": "dangerous_shortcut"})
                    self._send_json(403, {"error": "dangerous_shortcut_blocked"})
                    return
                if tool == "Type" and any(p.search(str(args.get("text") or "")) for p in SECRET_PATTERNS):
                    state.audit.write({"event": "TOOL_CALL", "actor": actor, "tool": tool, "decision": "DENY", "reason": "secret_typing_blocked"})
                    self._send_json(403, {"error": "secret_typing_blocked"})
                    return
                with state.lock:
                    if state.active_actor is not None and state.active_actor != actor:
                        state.audit.write({"event": "TOOL_CALL", "actor": actor, "tool": tool, "decision": "DENY", "reason": "single_actor_lock_403"})
                        self._send_json(403, {"error": "single_actor_lock_active"})
                        return
                    state.active_actor = actor
                try:
                    if tool in TIER_B_TOOLS:
                        ok_t, reason_t = state.consume_approval(approval_token, tool, args, force_expired=force_expired)
                        if not ok_t:
                            state.audit.write({"event": "TOOL_CALL", "actor": actor, "tool": tool, "decision": "DENY", "reason": reason_t, "params_hash": canonical_params_hash(tool, args)})
                            self._send_json(403, {"error": reason_t})
                            return
                    result = state.client.invoke(tool, args)
                    state.audit.write({"event": "TOOL_CALL", "actor": actor, "tool": tool, "decision": "APPROVE", "params_hash": result["params_hash"]})
                    self._send_json(200, {"status": "ok", "result": result})
                finally:
                    with state.lock:
                        if state.active_actor == actor:
                            state.active_actor = None
                return
            self._send_json(404, {"error": "not_found"})
    return Handler

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default=LOOPBACK_IP)
    parser.add_argument("--port", type=int, default=18965)
    parser.add_argument("--sg-port", type=int, default=18966)
    parser.add_argument("--sg-js", default="D:/GEMINI/PROJECT/staging-muse4ai-winmcp/sg-local/node_modules/supergateway/dist/index.js")
    parser.add_argument("--python-exe", default="D:/GEMINI/PROJECT/staging-muse4ai-winmcp/winmcp-venv-full/Scripts/python.exe")
    parser.add_argument("--audit-log", default="D:/GEMINI/PROJECT/staging-muse4ai-winmcp/audit/real_stack_audit.jsonl")
    parser.add_argument("--allowed-origin", action="append", default=[f"http://{LOOPBACK_IP}", "http://localhost"])
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if not is_loopback_host(args.host):
        print("FATAL: non-loopback bind forbidden", file=sys.stderr)
        return 2
    api_key = os.environ.get("MUSE4AI_BRIDGE_API_KEY", "")
    if len(api_key) < 16:
        print("FATAL: MUSE4AI_BRIDGE_API_KEY missing or <16 chars", file=sys.stderr)
        return 2
    client = SupergatewayStdioClient(
        args.sg_js, args.python_exe, args.sg_port,
        "Snapshot,Click,Move,Scroll,Type,Shortcut,DisplayInventory,ControlStatus",
        dry_run=args.dry_run,
    )
    client.start()
    audit = AuditLog(Path(args.audit_log))
    state = BridgeState(api_key=api_key, audit=audit, client=client)
    server_holder: Dict[str, Any] = {}
    server = ThreadingHTTPServer((LOOPBACK_IP, args.port), make_handler(state, args.allowed_origin, server_holder))
    server_holder["server"] = server
    audit.write({"event": "BRIDGE_START", "host": "loopback", "port": args.port, "transport": "sse", "dry_run": args.dry_run, "decision": "APPROVE"})
    try:
        server.serve_forever(poll_interval=0.2)
    finally:
        client.stop()
        server.server_close()
        audit.write({"event": "BRIDGE_STOP", "decision": "APPROVE"})
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
