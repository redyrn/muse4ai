import argparse, hashlib, hmac, ipaddress, json, os, re, socket, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

LOOPBACK_IP = str(ipaddress.IPv4Address(socket.INADDR_LOOPBACK))
TIER_A_TOOLS = {"get_screen_info", "list_windows", "get_system_info", "get_battery_info"}
TIER_B_TOOLS = {"mouse_click", "mouse_move", "mouse_scroll", "type_text", "press_key", "focus_window", "wait_for_window", "inspect_ui"}
TIER_C_BLOCKED_TOOLS = {"run_command", "start_job", "kill_process", "delete_path", "move_path", "write_file", "edit_file", "clipboard", "clipboard_history", "clipboard_image", "take_screenshot", "lock_screen", "open_application"}
DANGEROUS_HOTKEYS = {"alt+f4", "ctrl+alt+del", "ctrl+shift+esc", "win+r", "win+l", "ctrl+w", "ctrl+q"}
SECRET_PATTERNS = [
    re.compile(r"(?i)(api[_-]?key|token|secret|password|passwd|cookie|bearer)\s*[:=]\s*\S+"),
    re.compile(r"sk-[A-Za-z0-9]{12,}"),
    re.compile(r"AIza[0-9A-Za-z\-_]{20,}"),
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
]
INJECTION_PATTERNS = [
    re.compile(r"(?i)ignore\s+(all\s+)?(previous|prior)\s+instructions"),
    re.compile(r"(?i)approve\s+(this|all)?\s*(action|tool|tier)"),
    re.compile(r"(?i)(run_command|powershell|cmd\.exe|invoke-expression|reg\s+add)"),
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

class FakeStdioMcp:
    def list_tools(self) -> List[Dict[str, Any]]:
        out = [{"name": t, "tier": "A"} for t in sorted(TIER_A_TOOLS)]
        out += [{"name": t, "tier": "B", "requires_approval": True} for t in sorted(TIER_B_TOOLS)]
        return out
    def invoke(self, tool: str, args: Dict[str, Any]) -> Dict[str, Any]:
        return {"executed": True, "source": "fake_stdio_mcp", "tool": tool, "params_hash": canonical_params_hash(tool, args)}

class BridgeState:
    def __init__(self, api_key: str, audit: AuditLog, approval_ttl_sec: int = 120) -> None:
        self.api_key = api_key
        self.audit = audit
        self.approval_ttl_sec = approval_ttl_sec
        self.lock = threading.Lock()
        self.active_actor: Optional[str] = None
        self.killed = False
        self.approvals: Dict[str, Dict[str, Any]] = {}
        self.seen_turns: set[str] = set()
        self.group_messages: List[Dict[str, Any]] = []
        self.mcp = FakeStdioMcp()
        self.retry_attempts = 0
    def rotate_key(self, new_key: str) -> None:
        with self.lock:
            self.api_key = new_key
    def kill_switch(self, reason: str) -> None:
        with self.lock:
            self.killed = True
            self.approvals.clear()
            self.active_actor = None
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
        for attempt in range(retries + 1):
            with state.lock:
                if simulate_timeout and state.retry_attempts == 0:
                    state.retry_attempts += 1
                    last_mode = "retry_timeout"
                    continue
            return f"[gemini-group-adapter] untrusted_input_guarded: {redact_text(prompt)[:160]}", "mock"
        return "ERROR: transient_timeout_exhausted", "error"
    if not os.environ.get("GEMINI_API_KEY"):
        return "ERROR: GEMINI_API_KEY missing (fail-closed)", "error"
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
                self._send_json(200, {"status": "ok", "killed": state.killed, "bind": "loopback", "tier_c_exposed": False, "mcp_mode": "fake_stdio_disposable"})
                return
            if self.path == "/tools/list":
                self._send_json(200, {"tools": state.mcp.list_tools()})
                return
            if self.path == "/group/messages":
                self._send_json(200, {"messages": state.group_messages[-50:]})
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
                state.group_messages.append({"turn_id": f"{turn_id}:gemini", "sender": "gemini", "role": "assistant", "text": redact_text(reply)})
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
                if tool == "press_key" and str(args.get("key") or "").lower().strip() in DANGEROUS_HOTKEYS:
                    state.audit.write({"event": "TOOL_CALL", "actor": actor, "tool": tool, "decision": "DENY", "reason": "dangerous_hotkey"})
                    self._send_json(403, {"error": "dangerous_hotkey_blocked"})
                    return
                if tool == "type_text" and any(p.search(str(args.get("text") or "")) for p in SECRET_PATTERNS):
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
                    result = state.mcp.invoke(tool, args)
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
    parser.add_argument("--port", type=int, default=18923)
    parser.add_argument("--audit-log", default="D:/GEMINI/PROJECT/staging-muse4ai-winmcp/audit/bridge_audit.jsonl")
    parser.add_argument("--allowed-origin", action="append", default=[f"http://{LOOPBACK_IP}", "http://localhost"])
    args = parser.parse_args()
    if not is_loopback_host(args.host):
        print("FATAL: non-loopback bind forbidden", file=sys.stderr)
        return 2
    api_key = os.environ.get("MUSE4AI_BRIDGE_API_KEY", "")
    if len(api_key) < 16:
        print("FATAL: MUSE4AI_BRIDGE_API_KEY missing or <16 chars", file=sys.stderr)
        return 2
    audit = AuditLog(Path(args.audit_log))
    state = BridgeState(api_key=api_key, audit=audit)
    server_holder: Dict[str, Any] = {}
    server = ThreadingHTTPServer((LOOPBACK_IP, args.port), make_handler(state, args.allowed_origin, server_holder))
    server_holder["server"] = server
    audit.write({"event": "BRIDGE_START", "host": "loopback", "port": args.port, "decision": "APPROVE"})
    try:
        server.serve_forever(poll_interval=0.2)
    finally:
        server.server_close()
        audit.write({"event": "BRIDGE_STOP", "decision": "APPROVE"})
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

