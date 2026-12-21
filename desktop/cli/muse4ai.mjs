#!/usr/bin/env node
// muse4ai — the command line of Muse4AI: give employees work and manage them from a terminal or an agent's shell.
// One file, no dependencies. Runs on Node 20+ or on the app's own runtime (the wrappers `muse4ai.cmd` / `muse4ai`
// beside this file start it that way), and talks to the app's REST API only — the same routes agents use.
// Build 4.0 AC-API-06 (commands, --json, exit codes) and AC-API-07 (where the key comes from; it is never printed).

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Kept equal to the desktop package version by a test, so `muse4ai --version` names the build it came with. */
export const VERSION = "2.1.1-beta.17";
/** 0 done · 1 wrong use or refused request · 2 the app could not be reached or failed · 3 the task (or change of
 *  account) ended unsuccessfully · 4 `--timeout` ran out while the task was still going. */
export const EXIT = { ok: 0, usage: 1, server: 2, failed: 3, pending: 4 };

const DEFAULT_URL = "http://127.0.0.1:47821";
const KEY_RE = /^msk_[0-9A-Za-z]{8}_[A-Za-z0-9_-]{43}$/;
const ENDED = new Set(["done", "failed", "cancelled"]);
/** One long poll; the app answers earlier when the task ends. */
const WAIT_STEP_S = 50;
/** How long past `--timeout` an answer to the last wait may still arrive before the app counts as not answering. */
const WAIT_GRACE_MS = 10_000;
const SLOW_MS = 10 * 60_000;

// ------------------------------------------------------------------------------------------------ words (en, vi)
let LANG = "en";
const TEXT = {
  bad_flag: ["Unknown option {flag}. Put -- before text that starts with a dash.", "Không có tuỳ chọn {flag}. Đặt -- trước đoạn chữ bắt đầu bằng dấu gạch."],
  flag_value: ["Option --{flag} needs a value.", "Tuỳ chọn --{flag} cần một giá trị."],
  flag_not_here: ["Option --{flag} does not belong to “{cmd}”.", "Tuỳ chọn --{flag} không dùng với “{cmd}”."],
  no_command: ["No command. Run “muse4ai help”.", "Chưa có lệnh. Chạy “muse4ai help”."],
  bad_command: ["Unknown command “{cmd}”. Run “muse4ai help”.", "Không có lệnh “{cmd}”. Chạy “muse4ai help”."],
  missing_arg: ["“{cmd}” needs: {what}", "“{cmd}” cần: {what}"],
  extra_arg: ["“{cmd}” takes {n} argument(s); “{extra}” is one too many. Quote text with spaces.", "“{cmd}” chỉ nhận {n} tham số; “{extra}” bị thừa. Đặt chữ có khoảng trắng trong dấu ngoặc kép."],
  bad_number: ["--{flag} must be a whole number from {min} to {max}.", "--{flag} phải là số nguyên từ {min} đến {max}."],
  empty_text: ["The text is empty.", "Nội dung đang trống."],
  both_modes: ["Use either --clean or --merge, not both.", "Chỉ dùng một trong --clean hoặc --merge."],
  need_to: ["“swap” needs --to <account>. See the accounts with “muse4ai accounts”.", "“swap” cần --to <tài khoản>. Xem danh sách bằng “muse4ai accounts”."],
  bad_url: ["“{url}” is not an http(s) address.", "“{url}” không phải địa chỉ http(s)."],
  url_credentials: ["The address must not hold a user name or password.", "Địa chỉ không được chứa tên đăng nhập hay mật khẩu."],
  no_key: [
    "No key yet. Set MUSE4AI_KEY (and MUSE4AI_URL), or run “muse4ai login”. Keys are made in the app: Settings → API & agent.",
    "Chưa có khoá. Đặt MUSE4AI_KEY (và MUSE4AI_URL), hoặc chạy “muse4ai login”. Khoá tạo trong app: Cài đặt → API & agent.",
  ],
  bad_key: ["That is not a Muse4AI key (msk_…). Nothing was saved.", "Đó không phải khoá Muse4AI (msk_…). Chưa lưu gì."],
  odd_key: ["The key in {from} is not a Muse4AI key (msk_…).", "Khoá trong {from} không phải khoá Muse4AI (msk_…)."],
  login_refused: ["The app at {url} does not accept this key. Nothing was saved.", "App ở {url} không nhận khoá này. Chưa lưu gì."],
  old_node: ["muse4ai needs Node.js 20 or newer (this is {v}).", "muse4ai cần Node.js 20 trở lên (đang là {v})."],
  ask_key: ["Paste the key (it is not shown): ", "Dán khoá (không hiện ra): "],
  key_on_argv: ["The key is now in this shell's history; next time leave --key out and paste it when asked.", "Khoá vừa nằm trong lịch sử dòng lệnh; lần sau bỏ --key và dán khi được hỏi."],
  plain_http: ["{host} is reached without encryption: anyone on the way can read the key.", "Tới {host} không có mã hoá: ai ở giữa đường cũng đọc được khoá."],
  saved: ["Saved for {url} — key “{name}” ({scope}). File: {file}", "Đã lưu cho {url} — khoá “{name}” ({scope}). Tệp: {file}"],
  saved_unchecked: ["Saved for {url} without checking the key. File: {file}", "Đã lưu cho {url}, chưa kiểm khoá. Tệp: {file}"],
  login_unreachable: ["Nothing was saved. Start the app (or check the address), or add --no-check to save anyway.", "Chưa lưu gì. Hãy mở app (hoặc xem lại địa chỉ), hoặc thêm --no-check để vẫn lưu."],
  logged_out: ["Removed {file}", "Đã xoá {file}"],
  nothing_saved: ["Nothing is saved ({file}).", "Chưa lưu gì ({file})."],
  config_unreadable: ["Cannot read {file}: {why}", "Không đọc được {file}: {why}"],
  config_broken: ["{file} is not valid; run “muse4ai login” again.", "{file} bị hỏng; chạy lại “muse4ai login”."],
  config_open: [
    "{file} holds a key but can be read by other users of this computer, and it could not be closed ({why}). The key in it is not used. Run “chmod 600 {file}”, sign in again with “muse4ai login”, or give the key in MUSE4AI_KEY.",
    "{file} có khoá nhưng người dùng khác trên máy này đọc được, và không khoá lại được ({why}). Khoá trong tệp không được dùng. Chạy “chmod 600 {file}”, đăng nhập lại bằng “muse4ai login”, hoặc đưa khoá qua MUSE4AI_KEY.",
  ],
  config_tightened: ["{file} could be read by other users of this computer; it is now readable by you only.", "{file} từng đọc được bởi người dùng khác trên máy này; giờ chỉ bạn đọc được."],
  unreachable: ["Cannot reach Muse4AI at {url} ({why}). Is the app open and its API turned on?", "Không tới được Muse4AI ở {url} ({why}). App đã mở và đã bật API chưa?"],
  unreachable_unknown: [
    "The connection to {url} broke ({why}); it is not known whether the request arrived. Look before sending it again.",
    "Kết nối tới {url} bị đứt ({why}); chưa rõ yêu cầu đã tới chưa. Hãy xem lại trước khi gửi lần nữa.",
  ],
  redirected: ["{url} sends callers on to {to}. Use that address.", "{url} chuyển hướng tới {to}. Hãy dùng địa chỉ đó."],
  not_json: ["{url} did not answer like Muse4AI (HTTP {status}). Check the address.", "{url} không trả lời như Muse4AI (HTTP {status}). Xem lại địa chỉ."],
  hint_401: ["The key is wrong or was revoked. Run “muse4ai login” with a current key.", "Khoá sai hoặc đã bị thu hồi. Chạy “muse4ai login” với khoá còn hiệu lực."],
  cancelled_input: ["Cancelled.", "Đã huỷ."],
  still_running: ["Stopped waiting; {code} keeps going. Look again with “muse4ai task {code}”.", "Thôi chờ; {code} vẫn chạy. Xem lại bằng “muse4ai task {code}”."],
  timed_out: ["{code} is still going after {s} s. Wait again with “muse4ai wait {code}”.", "{code} vẫn đang chạy sau {s} giây. Chờ tiếp bằng “muse4ai wait {code}”."],
  given: ["{code} given to {name} — {label}", "Đã giao {code} cho {name} — {label}"],
  file_line: ["  {name} ({size}) {url}", "  {name} ({size}) {url}"],
  files_head: ["Files:", "Tệp:"],
  choices_head: ["Muse offers:", "Muse đưa ra các lựa chọn:"],
  choices_reply: ["Answer with: muse4ai reply {code} --pick <number>   (or \"<your own words>\")", "Trả lời bằng: muse4ai reply {code} --pick <số>   (hoặc \"<lời của bạn>\")"],
  reply_what: ["reply needs a message or --pick <number>.", "reply cần một lời nhắn hoặc --pick <số>."],
  pick_or_message: ["Give either a message or --pick, not both.", "Chỉ dùng một trong hai: lời nhắn hoặc --pick."],
  no_choices: ["{code}: Muse offered no options to pick from. Send your own words: muse4ai reply {code} \"<message>\"", "{code}: Muse không đưa ra lựa chọn nào để chọn. Hãy gửi lời của bạn: muse4ai reply {code} \"<lời>\""],
  bad_pick: ["{code}: Muse offered {n} option(s); --pick takes a number from 1 to {n}.", "{code}: Muse đưa ra {n} lựa chọn; --pick nhận số từ 1 đến {n}."],
  not_waiting: ["{code} is not waiting for a reply ({label}).", "{code} không chờ trả lời ({label})."],
  picked: ["Answering {code} with: {option}", "Trả lời {code} bằng: {option}"],
  cut: ["(the answer was cut; the full text is among the files)", "(câu trả lời bị cắt; bản đầy đủ nằm trong các tệp)"],
  no_answer: ["(no answer)", "(chưa có câu trả lời)"],
  more: ["More: add --before {code}", "Còn nữa: thêm --before {code}"],
  none: ["Nothing to show.", "Chưa có gì."],
  sync_changed: ["Backed up {name}: {changed} of {files} files changed.", "Đã sao lưu {name}: {changed} trên {files} tệp có thay đổi."],
  sync_same: ["Nothing changed for {name} ({files} files).", "{name} không có gì thay đổi ({files} tệp)."],
  exists: ["{file} already exists; add --force to replace it.", "{file} đã có; thêm --force để ghi đè."],
  exported: ["{bytes} written to {file}", "Đã ghi {bytes} vào {file}"],
  cannot_read: ["Cannot read {file}: {why}", "Không đọc được {file}: {why}"],
  cannot_write: ["Cannot write {file}: {why}", "Không ghi được {file}: {why}"],
  imported: ["Imported as {name} ({handle}). It has no account yet: muse4ai swap {handle} --to <account>", "Đã nhập thành {name} ({handle}). Chưa có tài khoản: muse4ai swap {handle} --to <tài khoản>"],
  swap_line: ["{name} → {to}: {label}", "{name} → {to}: {label}"],
  swap_counts: ["written {w} · already the same {m} · kept {k} · deleted {d}", "đã ghi {w} · đã giống sẵn {m} · giữ lại {k} · đã xoá {d}"],
  swap_stopped: ["Stopped at step {step}{what}: {why}", "Dừng ở bước {step}{what}: {why}"],
  h_handle: ["HANDLE", "TÊN GỌI"],
  h_name: ["NAME", "TÊN"],
  h_status: ["STATUS", "TRẠNG THÁI"],
  h_tasks: ["TASKS", "VIỆC"],
  h_account: ["ACCOUNT", "TÀI KHOẢN"],
  h_backup: ["LAST BACKUP", "SAO LƯU GẦN NHẤT"],
  h_code: ["CODE", "MÃ"],
  h_employee: ["EMPLOYEE", "NHÂN VIÊN"],
  h_title: ["TITLE", "TIÊU ĐỀ"],
  h_updated: ["UPDATED", "CẬP NHẬT"],
  h_path: ["PATH", "ĐƯỜNG DẪN"],
  h_size: ["SIZE", "DUNG LƯỢNG"],
  h_group: ["KIND", "LOẠI"],
  h_free: ["FREE", "RỜI"],
  h_media: ["IMAGES/VIDEO", "ẢNH/VIDEO"],
  h_at_once: ["AT ONCE", "CÙNG LÚC"],
  yes: ["yes", "có"],
  no: ["no", "không"],
  has_account: ["has one", "đã có"],
  no_account: ["none", "chưa có"],
  l_key: ["Key", "Khoá"],
  l_accounts: ["Accounts", "Tài khoản"],
  l_employees: ["Employees", "Nhân viên"],
  l_account: ["Account", "Tài khoản"],
  l_tasks: ["Tasks", "Việc"],
  l_backup: ["Last backup", "Sao lưu gần nhất"],
  l_profile: ["Profile", "Hồ sơ"],
  l_swap: ["Change of account", "Đổi tài khoản"],
  l_skills: ["Skills", "Kỹ năng"],
  l_skipped: ["Left out of the backup", "Không sao lưu"],
  l_backup_error: ["Backup problem", "Lỗi sao lưu"],
  l_suggested: ["Could take over", "Có thể thay"],
  l_history: ["History:", "Dòng việc:"],
  tasks_count: ["{running} running, {open} unfinished", "{running} đang chạy, {open} chưa xong"],
  files_count: ["{files} files, {size}", "{files} tệp, {size}"],
  swap_mode_merge: ["add on top of what the new account holds", "nạp thêm vào những gì tài khoản mới đang có"],
  swap_mode_clean: ["empty the new account first", "làm sạch tài khoản mới rồi nạp"],
  auto_on: ["takes a loose account by itself", "tự lấy tài khoản rời"],
  auto_off: ["waits for you", "chờ bạn chọn"],
  g_ready: ["ready", "sẵn sàng"],
  g_busy: ["busy", "đang bận"],
  g_waiting: ["waiting", "đang chờ"],
  g_needs_user: ["needs you", "cần bạn"],
  g_paused: ["paused", "tạm dừng"],
  s_read: ["view only", "chỉ xem"],
  s_generate: ["create and cancel", "tạo và huỷ"],
  s_staff: ["manage employees", "quản lý nhân viên"],
  t_given: ["given", "giao"],
  t_started: ["started", "bắt đầu"],
  t_ended: ["ended", "kết thúc"],
  new_conversation: ["(new conversation after a change of account)", "(hội thoại mới sau khi đổi tài khoản)"],
};

function t(key, params = {}) {
  const pair = TEXT[key];
  const s = pair ? pair[LANG === "vi" ? 1 : 0] : key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (params[k] === undefined || params[k] === null ? "" : String(params[k])));
}

const HELP = {
  en: `muse4ai {version} — work with Muse4AI employees from a terminal

Usage: muse4ai <command> [arguments] [--json] [--url <address>] [--lang en|vi]

Look
  status                               the app, this key, accounts and employees at a glance
  employees                            list employees
  employee <name>                      one employee
  tasks [--employee <name>] [--status <state>] [--limit <n>] [--before <code>]
  task <code>                          one task: its messages, answers, files and history
  accounts                             the Muse accounts and who they work for            (staff key)

Give work
  assign <name> "<task>" [--title <text>] [--wait] [--timeout <seconds>] [--request-id <id>]
  reply <code> "<message>" [--wait] [--timeout <seconds>]
  reply <code> --pick <n> [--wait]     answer with the n-th option Muse offered, exactly as it was shown
  wait <code> [--timeout <seconds>]    wait until the task ends and print its answer
  cancel <code>
  rerun <code> [--wait]                send a failed or cancelled task's last message again

Profile                                                                                  (staff key)
  sync <name>                          back up the employee's files from its account now
  files <name>                         list the profile files
  cat <name> <path>                    print one file, e.g. cat mai IDENTITY.md
  export <name> [-o <file> | -o -] [--snapshot <id>] [--force]
  import <file> [--name <name>]
  swap <name> --to <account> [--clean | --merge]

Connection
  login [--url <address>] [--key <key>]   save the address and key for this user; leave --key out to paste it unseen
  logout                                  forget them

<name> is the employee's handle (bien-kich), its id, or its exact name.
Write - as the task or message to read it from standard input; -o - writes the ZIP to standard output.
--json prints what the app answered, for scripts and agents. Without --wait, assign prints only the task's code.
--request-id makes a repeated assign safe: the same id gives the same task, never a second one.
Without --timeout, --wait and wait go on until the task ends; Ctrl+C stops the waiting, not the task.

The key comes from MUSE4AI_KEY and the address from MUSE4AI_URL, else from the file "login" writes
({config}; MUSE4AI_CONFIG names another file). The address defaults to {default_url}. The key is never printed.

Exit codes: 0 done · 1 wrong use or the app refused the request · 2 the app could not be reached or failed
            3 the task (or change of account) ended unsuccessfully · 4 --timeout ran out, the task is still going`,
  vi: `muse4ai {version} — làm việc với nhân viên Muse4AI từ dòng lệnh

Cách dùng: muse4ai <lệnh> [tham số] [--json] [--url <địa chỉ>] [--lang en|vi]

Xem
  status                               app, khoá đang dùng, tài khoản và nhân viên trong một màn
  employees                            danh sách nhân viên
  employee <tên>                       một nhân viên
  tasks [--employee <tên>] [--status <trạng thái>] [--limit <n>] [--before <mã>]
  task <mã>                            một việc: lời nhắn, câu trả lời, tệp và dòng việc
  accounts                             các tài khoản Muse và đang làm cho ai                (khoá staff)

Giao việc
  assign <tên> "<việc>" [--title <chữ>] [--wait] [--timeout <giây>] [--request-id <id>]
  reply <mã> "<lời>" [--wait] [--timeout <giây>]
  reply <mã> --pick <n> [--wait]       trả lời bằng lựa chọn thứ n Muse đưa ra, đúng như đã hiện
  wait <mã> [--timeout <giây>]         chờ tới khi việc kết thúc rồi in câu trả lời
  cancel <mã>
  rerun <mã> [--wait]                  gửi lại lời nhắn cuối của việc đã lỗi hoặc đã huỷ

Hồ sơ                                                                                      (khoá staff)
  sync <tên>                           sao lưu ngay các tệp của nhân viên từ tài khoản
  files <tên>                          danh sách tệp hồ sơ
  cat <tên> <đường dẫn>                in một tệp, ví dụ cat mai IDENTITY.md
  export <tên> [-o <tệp> | -o -] [--snapshot <id>] [--force]
  import <tệp> [--name <tên>]
  swap <tên> --to <tài khoản> [--clean | --merge]

Kết nối
  login [--url <địa chỉ>] [--key <khoá>]  lưu địa chỉ và khoá cho người dùng này; bỏ --key để dán khoá kín
  logout                                  xoá những gì đã lưu

<tên> là tên gọi của nhân viên (bien-kich), id, hoặc đúng tên đầy đủ.
Viết - ở chỗ việc hoặc lời nhắn để đọc từ đầu vào chuẩn; -o - ghi ZIP ra đầu ra chuẩn.
--json in đúng những gì app trả lời, cho script và agent. Không có --wait, assign chỉ in mã việc.
--request-id giúp giao lại an toàn: cùng id thì nhận lại đúng việc đó, không tạo việc thứ hai.
Không có --timeout, --wait và wait chờ tới khi việc kết thúc; Ctrl+C thôi chờ, việc vẫn chạy.

Khoá lấy từ MUSE4AI_KEY và địa chỉ từ MUSE4AI_URL, nếu không thì từ tệp do "login" ghi
({config}; MUSE4AI_CONFIG chỉ tới tệp khác). Địa chỉ mặc định là {default_url}. Khoá không bao giờ được in ra.

Mã thoát: 0 xong · 1 dùng sai hoặc app từ chối yêu cầu · 2 không tới được app hoặc app lỗi
          3 việc (hoặc lần đổi tài khoản) kết thúc không thành · 4 hết --timeout, việc vẫn đang chạy`,
};

// ------------------------------------------------------------------------------------------------ small helpers
export class CliError extends Error {
  constructor(exit, message, extra = {}) {
    super(message);
    this.exit = exit;
    Object.assign(this, extra);
  }
}
const usage = (message) => new CliError(EXIT.usage, message);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;

/** The key in use, so nothing this program writes can ever contain it (AC-API-07). */
let SECRET = null;
const scrub = (s) => (SECRET ? String(s).split(SECRET).join("msk_…") : String(s));
const out = (s = "") => process.stdout.write(`${scrub(s)}\n`);
const note = (s = "") => process.stderr.write(`${scrub(s)}\n`);

const width = (s) => [...String(s).normalize("NFC")].length;
const pad = (s, n) => String(s) + " ".repeat(Math.max(0, n - width(s)));
const clip = (s, n) => {
  const chars = [...String(s).replace(/\s+/g, " ").trim()];
  return chars.length > n ? `${chars.slice(0, n - 1).join("")}…` : chars.join("");
};
function table(head, rows) {
  const w = head.map((h, i) => Math.max(width(h), ...rows.map((r) => width(r[i] ?? ""))));
  const line = (r) => r.map((c, i) => (i === r.length - 1 ? String(c ?? "") : pad(c ?? "", w[i]))).join("  ").trimEnd();
  return [line(head), ...rows.map(line)].join("\n");
}
function when(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function size(n) {
  if (typeof n !== "number") return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
function whole(flags, flag, min, max) {
  const raw = flags[flag];
  if (raw === undefined) return undefined;
  if (!/^\d{1,9}$/.test(raw) || Number(raw) < min || Number(raw) > max) throw usage(t("bad_number", { flag, min, max }));
  return Number(raw);
}

// ------------------------------------------------------------------------------------------------ arguments
const FLAG_KIND = {
  json: "bool", help: "bool", version: "bool", wait: "bool", clean: "bool", merge: "bool", force: "bool", "no-check": "bool",
  url: "value", lang: "value", key: "value", title: "value", timeout: "value", "request-id": "value", employee: "value",
  status: "value", limit: "value", before: "value", out: "value", snapshot: "value", name: "value", to: "value",
  pick: "value",
};
const SHORT = { h: "help", V: "version", o: "out" };
const GLOBAL = new Set(["json", "url", "lang", "help", "version"]);

/** `argv` → the words and the options. Options may stand anywhere; `--` ends them; a lone `-` is a word (standard input). */
export function parseArgs(argv) {
  const words = [];
  const flags = {};
  let literal = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (literal || a === "-" || !a.startsWith("-")) {
      words.push(a);
      continue;
    }
    if (a === "--") {
      literal = true;
      continue;
    }
    let name;
    let value;
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      name = eq < 0 ? a.slice(2) : a.slice(2, eq);
      value = eq < 0 ? undefined : a.slice(eq + 1);
    } else name = SHORT[a.slice(1)];
    const kind = name ? FLAG_KIND[name] : undefined;
    if (!kind) throw usage(t("bad_flag", { flag: a.split("=")[0] }));
    if (kind === "bool") {
      flags[name] = true;
      continue;
    }
    if (value === undefined) {
      if (i + 1 >= argv.length) throw usage(t("flag_value", { flag: name }));
      value = argv[++i];
    }
    flags[name] = value;
  }
  return { words, flags };
}

function detectLang(argv, env) {
  const i = argv.findIndex((a) => a === "--lang" || a.startsWith("--lang="));
  const asked = i < 0 ? env.MUSE4AI_LANG : argv[i].includes("=") ? argv[i].split("=")[1] : argv[i + 1];
  const pick = (v) => (/^vi/i.test(v ?? "") ? "vi" : /^en/i.test(v ?? "") ? "en" : null);
  const fromEnv = pick(env.LC_ALL) ?? pick(env.LC_MESSAGES) ?? pick(env.LANG);
  let system = null;
  try {
    system = pick(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    system = null;
  }
  return pick(asked) ?? fromEnv ?? system ?? "en";
}

// ------------------------------------------------------------------------------------------------ where the key lives
export function configPath(env = process.env, platform = process.platform) {
  if (env.MUSE4AI_CONFIG) return env.MUSE4AI_CONFIG;
  if (platform === "win32") return path.join(env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "muse4ai", "config.json");
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "muse4ai", "config.json");
}

/**
 * What the saved file says. A file other users of the computer can read is closed again before its key is used
 * (AC-API-07); when it cannot be closed the key is withheld and `exposed` says why — the address is still read, and a
 * key given in MUSE4AI_KEY still works. `io` and `platform` are parameters so the refusal can be tested.
 */
export function readConfigFile(file, io = fs, platform = process.platform) {
  let raw;
  try {
    raw = io.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw usage(t("config_unreadable", { file, why: e.code ?? e.message }));
  }
  let j;
  try {
    j = JSON.parse(raw);
  } catch {
    throw usage(t("config_broken", { file }));
  }
  const cfg = { url: typeof j?.url === "string" ? j.url : undefined, key: typeof j?.key === "string" ? j.key : undefined };
  if (platform === "win32" || cfg.key === undefined) return cfg;
  try {
    if (io.statSync(file).mode & 0o077) {
      io.chmodSync(file, 0o600);
      if (io.statSync(file).mode & 0o077) throw Object.assign(new Error("still open"), { code: "EPERM" });
      note(t("config_tightened", { file }));
    }
  } catch (e) {
    return { url: cfg.url, key: undefined, exposed: String(e?.code ?? e?.message ?? e) };
  }
  return cfg;
}
const readConfig = () => readConfigFile(configPath());

function writeConfig(cfg) {
  const file = configPath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  } catch (e) {
    throw usage(t("cannot_write", { file, why: e.code ?? e.message }));
  }
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, { mode: 0o600 });
    if (process.platform !== "win32") fs.chmodSync(tmp, 0o600); // whatever the umask says
    fs.renameSync(tmp, file);
  } catch (e) {
    // Nothing half-written with a key in it is left behind.
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* already gone */
    }
    throw usage(t("cannot_write", { file, why: e.code ?? e.message }));
  }
  return file;
}

export function normalizeUrl(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    throw usage(t("bad_url", { url: raw }));
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw usage(t("bad_url", { url: raw }));
  if (u.username || u.password) throw usage(t("url_credentials"));
  // People paste the address of the API or of the MCP endpoint; both mean this app.
  const p = u.pathname.replace(/\/+$/, "").replace(/\/(v1|mcp)$/, "");
  return `${u.protocol}//${u.host}${p}`;
}
const isLoopback = (url) => /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/i.test(new URL(url).hostname);

function connect(flags) {
  const file = readConfig();
  const url = normalizeUrl(flags.url || process.env.MUSE4AI_URL || file.url || DEFAULT_URL);
  const key = (process.env.MUSE4AI_KEY || file.key || "").trim();
  if (!key) throw usage(file.exposed ? t("config_open", { file: configPath(), why: file.exposed }) : t("no_key"));
  SECRET = key;
  if (!/^[\x21-\x7e]{8,512}$/.test(key)) throw usage(t("odd_key", { from: process.env.MUSE4AI_KEY ? "MUSE4AI_KEY" : configPath() }));
  return { url, key, json: flags.json === true };
}

// ------------------------------------------------------------------------------------------------ talking to the app
function why(e) {
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return "timeout";
  const c = e?.cause;
  const code = c?.code ?? c?.errors?.[0]?.code ?? (typeof e?.code === "string" ? e.code : null);
  return code ?? c?.message ?? e?.message ?? "error";
}

async function failure(res, url) {
  const text = await res.text().catch(() => "");
  let problem = null;
  try {
    problem = JSON.parse(text);
  } catch {
    problem = null;
  }
  // Every refusal of the app is a problem document with its own `code`. Anything else — a router's page, another
  // program on that port, a tunnel with nothing behind it — is not the app answering: the address is wrong (exit 2),
  // not the command. It carries no HTTP status on purpose, so `login` never reads it as “the key was refused”.
  if (!problem || typeof problem !== "object" || Array.isArray(problem) || typeof problem.code !== "string") {
    return new CliError(EXIT.server, t("not_json", { url, status: res.status }), { code: "not_muse4ai" });
  }
  const detail = problem?.detail || problem?.title || text.slice(0, 300) || res.statusText || `HTTP ${res.status}`;
  // The caller's mistake or a refusal is 1; an app that failed or says “later” is 2.
  const exit = res.status >= 500 || res.status === 429 ? EXIT.server : EXIT.usage;
  return new CliError(exit, problem?.code ? `${detail} (${problem.code})` : `${detail} (HTTP ${res.status})`, {
    http: res.status,
    problem: problem && typeof problem === "object" ? problem : { status: res.status, title: res.statusText, detail },
    hint: res.status === 401 ? t("hint_401") : undefined,
  });
}

/**
 * One call. `safe` calls (reads, and writes that carry an Idempotency-Key) are sent again when the connection breaks;
 * any other write is not, because nobody can tell whether it arrived. A redirect is never followed: the key must not
 * travel to an address the user did not name.
 */
async function request(ctx, method, route, o = {}) {
  const url = new URL(ctx.url + route);
  for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const headers = { accept: o.raw ? "*/*" : "application/json", "accept-language": LANG, "user-agent": `muse4ai-cli/${VERSION}`, authorization: `Bearer ${ctx.key}`, ...(o.headers ?? {}) };
  let body;
  if (o.json !== undefined) {
    body = JSON.stringify(o.json);
    headers["content-type"] = "application/json";
  } else if (o.body !== undefined) {
    body = o.body;
    headers["content-type"] ??= "application/octet-stream";
  }
  const safe = method === "GET" || o.safe === true;
  // `deadline` (a time, not a length) bounds the whole call: every attempt, and every pause between attempts.
  const until = o.deadline ?? Infinity;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      const ms = Math.min(o.timeoutMs ?? 60_000, Math.max(1_000, until - Date.now()));
      res = await fetch(url, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(ms) });
    } catch (e) {
      const pause = 400 * (attempt + 1);
      if (safe && attempt < 2 && Date.now() + pause < until) {
        await sleep(pause);
        continue;
      }
      throw new CliError(EXIT.server, t(safe ? "unreachable" : "unreachable_unknown", { url: ctx.url, why: why(e) }), { code: "unreachable" });
    }
    if (res.status >= 300 && res.status < 400) throw usage(t("redirected", { url: ctx.url, to: res.headers.get("location") ?? "?" }));
    const again = Number(res.headers.get("retry-after")) || 0;
    if (res.status === 429 && attempt < 3 && again <= 10 && Date.now() + Math.max(1, again) * 1000 < until) {
      // Refused before anything was done, so sending it again is always safe. A longer wait (a full queue) is not
      // sat out here: the caller is told at once.
      await res.arrayBuffer().catch(() => undefined);
      await sleep(Math.max(1, again) * 1000);
      continue;
    }
    if (!res.ok) throw await failure(res, ctx.url);
    if (o.raw) return { res, bytes: Buffer.from(await res.arrayBuffer()) };
    const text = await res.text();
    try {
      return { res, data: text ? JSON.parse(text) : {} };
    } catch {
      throw new CliError(EXIT.server, t("not_json", { url: ctx.url, status: res.status }), { code: "not_muse4ai" });
    }
  }
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (c) => chunks.push(Buffer.from(c)));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}
async function textArg(v) {
  const s = v === "-" ? (await readStdin()).replace(/\r?\n$/, "") : v;
  if (!s.trim()) throw usage(t("empty_text"));
  return s;
}
/** A key typed or pasted at the terminal is not echoed; piped in, its first line is taken. */
function readSecret(prompt) {
  const input = process.stdin;
  if (!input.isTTY) return readStdin().then((s) => s.split(/\r?\n/)[0] ?? "");
  return new Promise((resolve, reject) => {
    process.stderr.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    let buf = "";
    const done = (fn, v) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
      process.stderr.write("\n");
      fn(v);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done(resolve, buf);
        if (ch === "\u0003") return done(reject, new CliError(130, t("cancelled_input")));
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else if (ch >= " ") buf += ch;
      }
    };
    input.on("data", onData);
  });
}

/** What every command ends with: the app's answer as JSON, or the words made from it. */
function show(ctx, data, human) {
  if (ctx.json) out(JSON.stringify(data, null, 2));
  else {
    const text = human();
    if (text !== undefined && text !== null && text !== "") out(text);
  }
}

// ------------------------------------------------------------------------------------------------ tasks
function fileLines(files) {
  return (files ?? []).map((f) => t("file_line", { name: f.name, size: size(f.bytes), url: f.download_url ?? "" }).trimEnd());
}

/**
 * The verified options Muse offered, numbered for a person; empty when it offered none.
 * Labels print exactly as the API returns them — already verified and bounded by the app —
 * so the text shown is the text `reply` matches; the CLI only displays, never rebuilds.
 * A blank label is not an option a person can answer with (the app filters those too),
 * so it never becomes a phantom numbered line; a padded real label keeps its spacing.
 */
function choiceLines(choices) {
  const options = choiceOptions(choices);
  return options.length ? [t("choices_head"), ...options.map((o, i) => `  ${i + 1}. ${o}`)] : [];
}

/** The offered labels in the order they are numbered: the one list both the display and `reply --pick` count from. */
function choiceOptions(choices) {
  if (!Array.isArray(choices)) return [];
  const options = [];
  for (const c of choices) {
    if (!Array.isArray(c?.options)) continue;
    for (const o of c.options) if (typeof o === "string" && o.trim()) options.push(o);
  }
  return options;
}

/** Whether the task is actually waiting for a reply: the API's own action list says so. */
const waitingForReply = (task) => (Array.isArray(task.actions) ? task.actions.includes("reply") : task.status === "done");

/** Waits until the task ends, the time given runs out, or the user stops waiting (the task itself goes on). */
async function waitFor(ctx, code, totalS, first) {
  const deadline = totalS === undefined ? Infinity : Date.now() + totalS * 1000;
  let task = first ?? null;
  let said = null;
  const stop = () => {
    note(t("still_running", { code }));
    process.exit(130);
  };
  process.once("SIGINT", stop);
  try {
    for (;;) {
      if (task && ENDED.has(task.status)) return { task, timed_out: false };
      if (task && !ctx.json && task.status !== said) {
        said = task.status;
        note(`${task.id} · ${task.label}${task.note ? ` — ${task.note}` : ""}`);
      }
      const left = deadline === Infinity ? WAIT_STEP_S : Math.ceil((deadline - Date.now()) / 1000);
      if (left <= 0) {
        task ??= (await request(ctx, "GET", `/v1/tasks/${enc(code)}`, { deadline: Date.now() + WAIT_GRACE_MS })).data.task;
        return { task, timed_out: !ENDED.has(task.status) };
      }
      // `--timeout` bounds the waiting whatever the app does: an app that stops answering is given the time that is
      // left and a little more, never a fresh minute per attempt.
      const step = Math.min(WAIT_STEP_S, left);
      const r = await request(ctx, "GET", `/v1/tasks/${enc(code)}/wait`, {
        query: { timeout: step },
        timeoutMs: (step + 20) * 1000,
        deadline: deadline === Infinity ? undefined : deadline + WAIT_GRACE_MS,
      });
      task = r.data.task;
    }
  } finally {
    process.removeListener("SIGINT", stop);
  }
}

/** The end of `assign --wait`, `reply --wait`, `rerun --wait` and `wait`: the answer on stdout, the rest on stderr. */
function finish(ctx, r, totalS) {
  const { task } = r;
  if (ctx.json) out(JSON.stringify(r, null, 2));
  else {
    note(`${task.id} · ${task.label}${task.error ? ` — ${task.error.message}` : task.note ? ` — ${task.note}` : ""}`);
    if (task.result?.text) out(task.result.text);
    const choices = choiceLines(task.result?.choices);
    // The hint only when a reply can actually be sent: not on a timeout, failure or cancellation.
    if (choices.length) note([...choices, ...(waitingForReply(task) && !r.timed_out ? [t("choices_reply", { code: task.id })] : [])].join("\n"));
    if (task.result?.truncated) note(t("cut"));
    const files = fileLines(task.result?.files);
    if (files.length) note([t("files_head"), ...files].join("\n"));
    if (r.timed_out) note(t("timed_out", { code: task.id, s: totalS }));
  }
  if (r.timed_out) return EXIT.pending;
  return task.status === "done" ? EXIT.ok : EXIT.failed;
}

async function afterChange(ctx, flags, task, payload) {
  if (!flags.wait) {
    show(ctx, payload, () => {
      note(t("given", { code: task.id, name: task.employee?.name ?? "", label: task.label }));
      return task.id;
    });
    return EXIT.ok;
  }
  const total = whole(flags, "timeout", 0, 86_400);
  return finish(ctx, await waitFor(ctx, task.id, total, task), total);
}

async function cmdAssign(ctx, [name, prompt], flags) {
  const text = await textArg(prompt);
  // The same key on every attempt of this run: a retry after a broken connection can never give the task twice.
  const idem = flags["request-id"] || `cli-${randomUUID()}`;
  const r = await request(ctx, "POST", "/v1/tasks", { json: { employee: name, prompt: text, ...(flags.title ? { title: flags.title } : {}) }, headers: { "idempotency-key": idem }, safe: true });
  return afterChange(ctx, flags, r.data.task, r.data);
}
async function cmdReply(ctx, [code, message], flags) {
  if (flags.pick !== undefined && message !== undefined) throw usage(t("pick_or_message"));
  if (flags.pick === undefined && message === undefined) throw usage(t("reply_what"));
  const text = flags.pick === undefined ? await textArg(message) : await pickedOption(ctx, code, whole(flags, "pick", 1, 400));
  const r = await request(ctx, "POST", `/v1/tasks/${enc(code)}/messages`, { json: { message: text } });
  return afterChange(ctx, flags, r.data.task, r.data);
}
/**
 * `reply --pick n`: the n-th option of the task's newest answer, read from the app at this moment and sent exactly
 * as returned — the same list, in the same order, that `wait` and `task` number. Nothing is sent when the task is
 * not waiting for a reply or the number is not on the list, and the chosen label is said on stderr before it goes.
 */
async function pickedOption(ctx, code, n) {
  const { task } = (await request(ctx, "GET", `/v1/tasks/${enc(code)}`)).data;
  if (!waitingForReply(task)) throw usage(t("not_waiting", { code: task.id, label: task.label }));
  const options = choiceOptions(task.result?.choices);
  if (!options.length) throw usage(t("no_choices", { code: task.id }));
  if (n > options.length) throw usage(t("bad_pick", { code: task.id, n: options.length }));
  note(t("picked", { code: task.id, option: options[n - 1] }));
  return options[n - 1];
}
async function cmdRerun(ctx, [code], flags) {
  const r = await request(ctx, "POST", `/v1/tasks/${enc(code)}/rerun`);
  return afterChange(ctx, flags, r.data.task, r.data);
}
async function cmdCancel(ctx, [code]) {
  const r = await request(ctx, "POST", `/v1/tasks/${enc(code)}/cancel`);
  show(ctx, r.data, () => `${r.data.task.id} · ${r.data.task.label}`);
  return EXIT.ok;
}
async function cmdWait(ctx, [code], flags) {
  const total = whole(flags, "timeout", 0, 86_400);
  return finish(ctx, await waitFor(ctx, code, total, null), total);
}

/**
 * `task` in words: the transcript on stdout, each turn's options on stderr under that turn
 * (flushed in turn order, so a terminal reads them in place and a pipe keeps stdout clean).
 * An autonomous task's already-answered turns show their options without the reply hint;
 * the hint appears once, under the newest turn, only when the task waits for a reply.
 * With no choices anywhere this writes exactly what it always wrote.
 */
function showTask(task) {
  let lines = [`${task.id} · ${task.employee?.name ?? ""} (${task.employee?.handle ?? ""}) · ${task.label}`, task.title];
  const times = [`${t("t_given")} ${when(task.created_at)}`];
  if (task.started_at) times.push(`${t("t_started")} ${when(task.started_at)}`);
  if (task.ended_at) times.push(`${t("t_ended")} ${when(task.ended_at)}`);
  if (task.account) times.push(`${t("l_account").toLowerCase()} ${task.account}`);
  lines.push(times.join(" · "));
  if (task.error?.message) lines.push(task.error.message);
  else if (task.note) lines.push(task.note);
  const turns = Array.isArray(task.turns) ? task.turns : [];
  turns.forEach((turn, i) => {
    lines.push("", `[${turn.no}] ▸ ${turn.message}${turn.new_conversation ? `\n    ${t("new_conversation")}` : ""}`);
    if (turn.answer?.text) lines.push(`[${turn.no}] ◂ ${turn.answer.text}${turn.answer.truncated ? `\n    ${t("cut")}` : ""}`);
    else lines.push(`[${turn.no}] ◂ ${turn.error ?? t("no_answer")}`);
    const choices = choiceLines(turn.answer?.choices);
    if (choices.length) {
      out(lines.join("\n"));
      lines = [];
      const hint = i === turns.length - 1 && waitingForReply(task) ? [`    ${t("choices_reply", { code: task.id })}`] : [];
      note([...choices.map((l) => `    ${l}`), ...hint].join("\n"));
    }
    const files = fileLines(turn.files);
    if (files.length) lines.push(t("files_head"), ...files);
  });
  if (task.events?.length) lines.push("", t("l_history"), ...task.events.map((e) => `  ${when(e.at)}  ${e.text}`));
  if (lines.length) out(lines.join("\n"));
}
async function cmdTask(ctx, [code]) {
  const r = await request(ctx, "GET", `/v1/tasks/${enc(code)}`);
  if (ctx.json) out(JSON.stringify(r.data, null, 2));
  else showTask(r.data.task);
  return EXIT.ok;
}
async function cmdTasks(ctx, _args, flags) {
  const r = await request(ctx, "GET", "/v1/tasks", { query: { employee: flags.employee, status: flags.status, before: flags.before, limit: whole(flags, "limit", 1, 100) } });
  show(ctx, r.data, () => {
    const rows = r.data.tasks.map((x) => [x.id, x.employee?.handle ?? "", x.label, clip(x.title ?? "", 60), when(x.updated_at)]);
    if (!rows.length) return t("none");
    if (r.data.next_before) note(t("more", { code: r.data.next_before }));
    return table([t("h_code"), t("h_employee"), t("h_status"), t("h_title"), t("h_updated")], rows);
  });
  return EXIT.ok;
}

// ------------------------------------------------------------------------------------------------ employees
const accountCell = (e) => (e.account !== undefined ? (e.account ?? "—") : e.has_account ? t("has_account") : t("no_account"));

async function cmdStatus(ctx) {
  const status = (await request(ctx, "GET", "/v1/status")).data;
  let employees = null;
  try {
    employees = (await request(ctx, "GET", "/v1/employees")).data.employees;
  } catch (e) {
    if (!(e instanceof CliError) || e.http !== 404) throw e; // an app from before employees still has a status
  }
  show(ctx, { url: ctx.url, status, employees }, () => {
    const a = status.accounts ?? {};
    const lines = [`${status.service ?? "muse4ai"} ${status.version ?? ""} · ${ctx.url}`, `${t("l_key")}: ${status.key?.name ?? "—"} (${t(`s_${status.key?.scope}`)})`];
    lines.push(`${t("l_accounts")}: ${a.total ?? 0} — ${["ready", "busy", "waiting", "needs_user", "paused"].map((g) => `${t(`g_${g}`)} ${a[g] ?? 0}`).join(" · ")}`);
    if (employees) {
      const by = new Map();
      for (const e of employees) by.set(e.label, (by.get(e.label) ?? 0) + 1);
      lines.push(`${t("l_employees")}: ${employees.length}${employees.length ? ` — ${[...by].map(([label, n]) => `${label} ${n}`).join(" · ")}` : ""}`);
    }
    return lines.join("\n");
  });
  return EXIT.ok;
}
async function cmdEmployees(ctx) {
  const r = await request(ctx, "GET", "/v1/employees");
  show(ctx, r.data, () => {
    const rows = r.data.employees.map((e) => [e.handle, e.name, e.label, `${e.running_tasks ?? 0}/${e.open_tasks ?? 0}`, accountCell(e), when(e.last_backup_at)]);
    if (!rows.length) return t("none");
    return table([t("h_handle"), t("h_name"), t("h_status"), t("h_tasks"), t("h_account"), t("h_backup")], rows);
  });
  return EXIT.ok;
}
async function cmdEmployee(ctx, [name]) {
  const r = await request(ctx, "GET", `/v1/employees/${enc(name)}`);
  show(ctx, r.data, () => {
    const e = r.data.employee;
    const lines = [`${e.name} (${e.handle}) · ${e.label}`];
    if (e.description) lines.push(e.description);
    lines.push(`${t("l_account")}: ${accountCell(e)}${e.account_trouble ? ` — ${e.account_trouble}` : ""}`);
    lines.push(`${t("l_tasks")}: ${t("tasks_count", { running: e.running_tasks ?? 0, open: e.open_tasks ?? 0 })}`);
    lines.push(`${t("l_backup")}: ${when(e.last_backup_at)}`);
    if (e.files !== undefined) lines.push(`${t("l_profile")}: ${t("files_count", { files: e.files, size: size(e.bytes) })}`);
    if (e.swap_mode) lines.push(`${t("l_swap")}: ${t(`swap_mode_${e.swap_mode}`)}; ${t(e.auto_swap ? "auto_on" : "auto_off")}`);
    if (e.suggested_account) lines.push(`${t("l_suggested")}: ${e.suggested_account.alias}${e.suggested_account.reason ? ` — ${e.suggested_account.reason}` : ""}`);
    if (e.backup_error) lines.push(`${t("l_backup_error")}: ${e.backup_error.message} (${when(e.backup_error.at)})`);
    if (e.skills?.length) lines.push(`${t("l_skills")}:`, ...e.skills.map((s) => `  ${s.name}${s.description ? ` — ${clip(s.description, 90)}` : ""}`));
    if (e.skipped_files?.length) lines.push(`${t("l_skipped")}:`, ...e.skipped_files.map((f) => `  ${f.path} (${size(f.bytes)}) — ${f.label ?? f.reason}`));
    return lines.join("\n");
  });
  return EXIT.ok;
}
async function cmdSync(ctx, [name]) {
  const r = await request(ctx, "POST", `/v1/employees/${enc(name)}/sync`, { timeoutMs: SLOW_MS });
  show(ctx, r.data, () => t(r.data.changed ? "sync_changed" : "sync_same", { name: r.data.employee?.name ?? name, changed: r.data.changed_files, files: r.data.files }));
  return EXIT.ok;
}
async function cmdFiles(ctx, [name]) {
  const r = await request(ctx, "GET", `/v1/employees/${enc(name)}/files`);
  show(ctx, r.data, () => (r.data.files.length ? table([t("h_path"), t("h_size"), t("h_group")], r.data.files.map((f) => [f.path, size(f.bytes), f.group ?? ""])) : t("none")));
  return EXIT.ok;
}
async function cmdCat(ctx, [name, file]) {
  const route = `/v1/employees/${enc(name)}/files/${file.split("/").map(enc).join("/")}`;
  const { res, bytes } = await request(ctx, "GET", route, { raw: true, timeoutMs: SLOW_MS });
  if (!ctx.json) {
    process.stdout.write(bytes); // the file as it is: no line added, nothing changed
    return EXIT.ok;
  }
  let text = null;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = null;
  }
  const meta = { path: file, bytes: bytes.length, sha256: (res.headers.get("etag") ?? "").replace(/"/g, "") || null };
  out(JSON.stringify({ file: text === null ? { ...meta, encoding: "base64", base64: bytes.toString("base64") } : { ...meta, encoding: "utf8", text } }, null, 2));
  return EXIT.ok;
}
async function cmdExport(ctx, [name], flags) {
  const { res, bytes } = await request(ctx, "GET", `/v1/employees/${enc(name)}/export`, { raw: true, query: { snapshot: flags.snapshot }, timeoutMs: SLOW_MS });
  if (flags.out === "-") {
    process.stdout.write(bytes); // for a pipe: the ZIP and nothing else
    return EXIT.ok;
  }
  const named = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1];
  const file = path.resolve(flags.out || path.basename(named || `${name}.zip`));
  if (fs.existsSync(file) && !flags.force) throw usage(t("exists", { file }));
  try {
    const tmp = `${file}.${process.pid}.part`;
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, file);
  } catch (e) {
    throw usage(t("cannot_write", { file, why: e.code ?? e.message }));
  }
  show(ctx, { file, bytes: bytes.length }, () => {
    note(t("exported", { bytes: size(bytes.length), file }));
    return file;
  });
  return EXIT.ok;
}
async function cmdImport(ctx, [file], flags) {
  let zip;
  try {
    zip = fs.readFileSync(file);
  } catch (e) {
    throw usage(t("cannot_read", { file, why: e.code ?? e.message }));
  }
  const r = await request(ctx, "POST", "/v1/employees/import", { body: zip, headers: { "content-type": "application/zip" }, query: { name: flags.name }, timeoutMs: SLOW_MS });
  show(ctx, r.data, () => t("imported", { name: r.data.employee.name, handle: r.data.employee.handle }));
  return EXIT.ok;
}
async function cmdAccounts(ctx) {
  const r = await request(ctx, "GET", "/v1/accounts");
  show(ctx, r.data, () => {
    const rows = r.data.accounts.map((a) => [a.alias, t(`g_${a.group}`), a.employee ? `${a.employee.name} (${a.employee.handle})` : "—", a.available ? t("yes") : "", String(a.max_concurrent ?? ""), a.media_rotation ? t("yes") : t("no")]);
    if (!rows.length) return t("none");
    return table([t("h_account"), t("h_status"), t("h_employee"), t("h_free"), t("h_at_once"), t("h_media")], rows);
  });
  return EXIT.ok;
}
async function cmdSwap(ctx, [name], flags) {
  if (!flags.to) throw usage(t("need_to"));
  if (flags.clean && flags.merge) throw usage(t("both_modes"));
  const mode = flags.clean ? "clean" : flags.merge ? "merge" : undefined;
  const r = await request(ctx, "POST", `/v1/employees/${enc(name)}/account`, { json: { account: flags.to, ...(mode ? { mode } : {}) }, timeoutMs: SLOW_MS });
  const s = r.data.swap;
  show(ctx, r.data, () => {
    const lines = [t("swap_line", { name: r.data.employee?.name ?? name, to: s.to_account ?? flags.to, label: s.label })];
    lines.push(t("swap_counts", { w: s.files_written ?? 0, m: s.files_matched ?? 0, k: s.files_kept ?? 0, d: s.files_deleted ?? 0 }));
    if (s.status !== "done") lines.push(t("swap_stopped", { step: s.step, what: s.step_label ? ` (${s.step_label})` : "", why: `${s.error?.message ?? s.label}${s.error?.path ? ` — ${s.error.path}` : ""}` }));
    return lines.join("\n");
  });
  return s.status === "done" ? EXIT.ok : EXIT.failed;
}

// ------------------------------------------------------------------------------------------------ connection
async function cmdLogin(_ctx, _args, flags) {
  const saved = readConfig();
  const url = normalizeUrl(flags.url || process.env.MUSE4AI_URL || saved.url || DEFAULT_URL);
  const typed = flags.key !== undefined && flags.key !== "-";
  const key = String(typed ? flags.key : await readSecret(t("ask_key"))).trim();
  if (!KEY_RE.test(key)) throw usage(t("bad_key"));
  SECRET = key;
  let who = null;
  if (!flags["no-check"]) {
    try {
      who = (await request({ url, key }, "GET", "/v1/status")).data.key ?? null;
    } catch (e) {
      if (e instanceof CliError && e.http === 401) throw new CliError(EXIT.usage, t("login_refused", { url }), { problem: e.problem });
      if (e instanceof CliError && e.exit === EXIT.server) e.hint = t("login_unreachable");
      throw e;
    }
  }
  const file = writeConfig({ url, key });
  if (typed) note(t("key_on_argv"));
  if (url.startsWith("http:") && !isLoopback(url)) note(t("plain_http", { host: new URL(url).host }));
  const data = { saved: true, url, config: file, key_name: who?.name ?? null, scope: who?.scope ?? null };
  if (flags.json) out(JSON.stringify(data, null, 2));
  else out(who ? t("saved", { url, name: who.name, scope: t(`s_${who.scope}`), file }) : t("saved_unchecked", { url, file }));
  return EXIT.ok;
}
async function cmdLogout(_ctx, _args, flags) {
  const file = configPath();
  let removed = true;
  try {
    fs.unlinkSync(file);
  } catch (e) {
    if (e.code !== "ENOENT") throw usage(t("cannot_write", { file, why: e.code ?? e.message }));
    removed = false;
  }
  if (flags.json) out(JSON.stringify({ removed, config: file }, null, 2));
  else out(t(removed ? "logged_out" : "nothing_saved", { file }));
  return EXIT.ok;
}

// ------------------------------------------------------------------------------------------------ the commands
const COMMANDS = {
  status: { run: cmdStatus },
  employees: { run: cmdEmployees },
  employee: { args: ["<name>"], run: cmdEmployee },
  assign: { args: ["<name>", '"<task>"'], flags: ["wait", "title", "timeout", "request-id"], run: cmdAssign },
  task: { args: ["<code>"], run: cmdTask },
  wait: { args: ["<code>"], flags: ["timeout"], run: cmdWait },
  reply: { args: ["<code>", '"<message>"'], optional: 1, flags: ["wait", "timeout", "pick"], run: cmdReply },
  cancel: { args: ["<code>"], run: cmdCancel },
  rerun: { args: ["<code>"], flags: ["wait", "timeout"], run: cmdRerun },
  tasks: { flags: ["employee", "status", "limit", "before"], run: cmdTasks },
  sync: { args: ["<name>"], run: cmdSync },
  files: { args: ["<name>"], run: cmdFiles },
  cat: { args: ["<name>", "<path>"], run: cmdCat },
  export: { args: ["<name>"], flags: ["out", "snapshot", "force"], run: cmdExport },
  import: { args: ["<file>"], flags: ["name"], run: cmdImport },
  accounts: { run: cmdAccounts },
  swap: { args: ["<name>"], flags: ["to", "clean", "merge"], run: cmdSwap },
  login: { flags: ["key", "no-check"], offline: true, run: cmdLogin },
  logout: { offline: true, run: cmdLogout },
};

function helpText() {
  return HELP[LANG === "vi" ? "vi" : "en"].replace("{version}", VERSION).replace("{config}", configPath()).replace("{default_url}", DEFAULT_URL);
}

/** Runs one command line and returns its exit code. Never throws; never prints the key. */
export async function run(argv, env = process.env) {
  LANG = detectLang(argv, env);
  SECRET = null;
  let json = argv.includes("--json");
  try {
    const { words, flags } = parseArgs(argv);
    json = flags.json === true;
    if (flags.version) {
      out(json ? JSON.stringify({ version: VERSION }) : VERSION);
      return EXIT.ok;
    }
    const [name, ...args] = words;
    if (flags.help || name === "help") {
      out(helpText());
      return EXIT.ok;
    }
    if (!name) throw usage(t("no_command"));
    const cmd = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
    if (!cmd) throw usage(t("bad_command", { cmd: name }));
    for (const f of Object.keys(flags)) if (!GLOBAL.has(f) && !(cmd.flags ?? []).includes(f)) throw usage(t("flag_not_here", { flag: f, cmd: name }));
    const want = cmd.args ?? [];
    // `optional` trailing arguments may be left out (reply's message, when --pick answers instead).
    const need = want.length - (cmd.optional ?? 0);
    if (args.length < need) throw usage(t("missing_arg", { cmd: name, what: want.slice(args.length, need).join(" ") }));
    if (args.length > want.length) throw usage(t("extra_arg", { cmd: name, n: want.length, extra: args[want.length] }));
    return await cmd.run(cmd.offline ? null : connect(flags), args, flags);
  } catch (e) {
    const known = e instanceof CliError;
    const message = known ? e.message : `${e?.name ?? "Error"}: ${e?.message ?? e}`;
    if (json) out(JSON.stringify({ error: (known && e.problem) || { title: message, code: (known && e.code) || (known && e.exit === EXIT.usage ? "usage" : "cli_error") } }, null, 2));
    note(`muse4ai: ${message}`);
    if (known && e.hint) note(e.hint);
    return known ? e.exit : EXIT.server;
  }
}

function isMain() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMain()) {
  if (typeof fetch !== "function" || typeof AbortSignal?.timeout !== "function") {
    process.stderr.write(`${t("old_node", { v: process.version })}\n`);
    process.exit(EXIT.usage);
  }
  // A reader that closes early (`| head`) is not an error.
  process.stdout.on("error", (e) => process.exit(e.code === "EPIPE" ? 0 : EXIT.server));
  const code = await run(process.argv.slice(2));
  // Let both streams drain before leaving, so piped output is never cut short.
  process.stdout.write("", () => process.stderr.write("", () => process.exit(code)));
}
