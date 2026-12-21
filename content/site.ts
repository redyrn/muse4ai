import type { Author, Release } from "./types";

/**
 * Public origin used for canonical, hreflang, sitemap, og:image and the app's update manifest (R3-WEB.2, AC-WEB-01).
 * The custom domain is the primary address; muse4ai.lovable.app answers with a 302 to it (measured 06/11/2026).
 */
export const SITE_URL = "https://muse4ai.andrewbabo.com";

/**
 * The public source repository (MIT). One entry so the site, the guide and the
 * machine mirrors can never point at different addresses.
 */
export const REPO = {
  owner: "andrew-babo",
  name: "muse4ai",
  url: "https://github.com/andrew-babo/muse4ai",
  cloneUrl: "https://github.com/andrew-babo/muse4ai.git",
  issuesUrl: "https://github.com/andrew-babo/muse4ai/issues",
  license: "MIT",
  language: "TypeScript",
  /** Top-level folders a reader can open straight away. */
  folders: ["desktop", "content", "agent-kit", "scripts", "docs"],
} as const;


export const AUTHOR: Author = {
  name: "Andrew Babo",
  bio: null,
  // Only profiles Andrew provides and that are live (R3-AUTHOR.2).
  sameAs: [],
};

/** Newest first. `url = null` keeps the download page in "private beta" mode. */
export const RELEASES: Release[] = [
{
  "version": "2.1.1-beta.27",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Hardened local Streamable HTTP MCP bridge for Muse4AI (Host/Origin loopback validation, per-IP rate limit, structured tool schemas and safety annotations, write-tool approval gate returning 403, isTest=true guard on disposable group test messages, optional bearer token auth via env, in-memory audit ring buffer) and old->new values logged in auto-approval toggle audit reason.",
      "vi": "Tang cuong bao mat cau noi Streamable HTTP MCP cuc bo (kiem tra Host/Origin loopback, gioi han toc do, cong phe duyet write-tool 403, guard isTest=true, xac thuc bearer tuy chon, bo dem audit) va ghi log old->new cho auto-approval.",
      "zh": "加固本地 Streamable HTTP MCP 桥接（Host/Origin 回环校验、IP 限流、写工具审批门禁 403、isTest=true 隔离保护、可选环境变量 Bearer 认证、审计环形缓冲区），并在自动审批审计日志中记录 old->new。",
      "ja": "ローカル Streamable HTTP MCP ブリッジのセキュリティ強化（Host/Origin ループバック検証、レート制限、書き込みツール承認ゲート 403、isTest=true 保護、任意の Bearer 認証、監査リングバッファ）および自動承認ログへの old->new 記録を追加しました。"
    }
  ]
},
{
  "version": "2.1.1-beta.26",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Per-account operational auto-approval (default OFF, forbidden scopes locked, persistent audit log), honest Gemini Plus MCP HTTP bridge/adapter for Grup Chat (health-check, reconnect, allow-listed read-only tool call, disposable test messaging), and SWARM 5x3 disposable runtime test harness.",
      "vi": "Them tu dong phe duyet van hanh theo tung tai khoan (mac dinh TAT, nhat ky kiem toan), cau noi MCP Gemini Plus cho Grup Chat va bo kiem thu SWARM 5x3 co lap.",
      "zh": "新增按账户的操作自动审批（默认关闭，禁止敏感范围，审计日志持久化）、用于群聊的 Gemini Plus MCP 桥接适配器及 SWARM 5x3 隔离测试套件。",
      "ja": "アカウント別の運用自動承認（デフォルトオフ、監査ログ永続化）、グループチャット用 Gemini Plus MCP ブリッジ、SWARM 5x3 隔離テストを追加しました。"
    }
  ]
},
{
  "version": "2.1.1-beta.24",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Disposable isolated test items (🧪 UJI SEKALI PAKAI — BOLEH DIHAPUS) for safe GUI testing of Keputusan and Tugas: create, type, paste, resolve, badge updates, steer, delete with internal is_test guard, and leftover cleanup without touching real decisions or tasks.",
      "vi": "Muc kiem thu dung mot lan co lap de kiem thu giao dien an toan cho Quyet dinh va Nhiem vu ma khong cham vao du lieu that.",
      "zh": "新增一次性隔离测试项，安全测试决策和任务界面操作（输入、粘贴、解决、角标、纠偏、删除与清理），绝不触碰真实数据。",
      "ja": "実際の決定やタスクに触れずに GUI を安全にテストできる使い捨ての隔離テスト項目を追加しました。"
    }
  ]
},
{
  "version": "2.1.1-beta.23",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Release workflow fix: checkout repository before downloading build artifacts so latest.json is generated beside the installers. Includes all beta.19 audit fixes (updater redirects/404, Keputusan evidence binding, resolve badge decrement, steer/owner tests).",
      "vi": "Sua workflow release: checkout truoc khi tai artifact de tao latest.json canh bo cai. Bao gom toan bo ban sua loi beta.19.",
      "zh": "修复发布工作流：在下载构建产物前检出仓库，以便在安装包旁生成 latest.json。包含所有 beta.19 审计修复。",
      "ja": "リリースワークフロー修正：インストーラーの横に latest.json を生成するため成果物ダウンロード前にチェックアウトを実行。beta.19 の全修正を含みます。"
    }
  ]
},
{
  "version": "2.1.1-beta.22",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Fix beta.19 regressions: allow same-repo GitHub release redirects, surface HTTP 404 cleanly, generate latest.json in release workflow, fix Keputusan evidence input binding ([d.key]), resolve badge decrement, and add regression tests.",
      "vi": "Sua loi beta.19: cho phep chuyen huong GitHub cung repo, bao ma HTTP 404 ro rang, tao latest.json trong release workflow, sua rang buoc o nhap bang chung Quyet dinh ([d.key]) va them test hoi quy.",
      "zh": "修复 beta.19 回归问题：允许同仓库 GitHub 发布重定向，清晰报告 HTTP 404，在发布工作流中生成 latest.json，修复决策证据输入绑定（[d.key]）并添加回归测试。",
      "ja": "beta.19 の回帰不具合を修正：同一リポジトリの GitHub リリースリダイレクトを許可、HTTP 404 を正確に通知、リリースワークフローで latest.json を生成、決定の証拠入力バインディング（[d.key]）を修正し回帰テストを追加。"
    }
  ]
},
{
  "version": "2.1.1-beta.19",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Installer fix: define helper T before trap in install.ps1 so setup.iss CurStepChanged never fails with CommandNotFoundException; add LOCALAPPDATA/PATH fallback for ISCC.exe in package-setup.mjs.",
      "vi": "Sua trinh cai: dinh nghia ham T truoc trap trong install.ps1 va bo sung du phong ISCC.exe trong package-setup.mjs.",
      "zh": "安装程序修复：在 install.ps1 中于 trap 之前定义 T，并在 package-setup.mjs 中增加 ISCC.exe 回退。",
      "ja": "インストーラー修正：install.ps1 で trap より前に T を定義し、package-setup.mjs に ISCC.exe フォールバックを追加。"
    }
  ]
},
{
  "version": "2.1.1-beta.18",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Installer fix: guard empty $env:LOCALAPPDATA in install.ps1 param/defaultRoot fallback so WindowsPowerShell never fails before trap/ResultFile.",
      "vi": "Sua trinh cai: du phong $env:LOCALAPPDATA rong trong install.ps1 de khong loi truoc khi ghi ResultFile.",
      "zh": "安装程序修复：在 install.ps1 中为 $env:LOCALAPPDATA 添加回退，避免在写入 ResultFile 前报错。",
      "ja": "インストーラー修正：install.ps1 の $env:LOCALAPPDATA 空値フォールバックを追加し、ResultFile 前の失敗を防止。"
    }
  ]
},
{
  "version": "2.1.1-beta.17",
  "date": "2026-12-21",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Installer fix: guard LoadStringsFromFile with FileExists in setup.iss and include PowerShell exit code in failure diagnostics without touching user data.",
      "vi": "Sua trinh cai: kiem tra FileExists truoc LoadStringsFromFile trong setup.iss va kem ma thoat PowerShell khi loi.",
      "zh": "安装程序修复：在 setup.iss 中先检查 FileExists 再调用 LoadStringsFromFile，并在失败时附带退出码。",
      "ja": "インストーラー修正：setup.iss で FileExists 確認後に LoadStringsFromFile を呼び出し、失敗時に終了コードを表示。"
    }
  ]
},
{
  "version": "2.1.1-beta.16",
  "date": "2026-12-20",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Grup queue cleanup: Bekukan Grup always cancels every active task and sync never resurrects cancelled tasks, Bersihkan antrean lama archives cancelled/failed/duplicate tasks without deleting the timeline, handoffs are capped by active tasks per group while Redy's direct review/decision messages are never budget-locked, task cards stay readable, and Multica Fase 1 work-item owner, decision inbox, and steer are included.",
      "vi": "Grup: Bekukan membatalkan semua tugas aktif, Bersihkan antrean lama mengarsipkan tugas lama, pesan langsung Redy tidak dikunci anggaran.",
      "zh": "Grup queue cleanup: freeze cancels active tasks, archive old queue, owner/inbox/steer included.",
      "ja": "Grup queue cleanup: freeze cancels active tasks, archive old queue, owner/inbox/steer included."
    }
  ]
},
{
  "version": "2.1.1-beta.13",
  "date": "2026-12-20",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Grup panel tabs fix: all seven inspector tabs wrap into visible rows instead of being cut off in a hidden horizontal scroll, so Ringkasan, SWARM, Tugas, Kendala, Bukti, Anggota, and Aturan are all clickable at any panel width.",
      "vi": "Panel Grup: semua tujuh tab terlihat dan dapat diklik, tidak lagi terpotong scroll horizontal tersembunyi.",
      "zh": "Grup panel tabs fix: all seven tabs wrap and stay clickable.",
      "ja": "Grup panel tabs fix: all seven tabs wrap and stay clickable."
    }
  ]
},
{
  "version": "2.1.1-beta.12",
  "date": "2026-12-20",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "SWARM board fix: wider inspector on the SWARM tab, collapsible per-head cards with short names and clear quota/status, subagent status rises from head-reply evidence (dispatched/done + marker, blocked runtime) instead of staying on waiting-for-runtime, and Resume no longer revives a frozen SWARM run.",
      "vi": "SWARM: papan lebih lega, kartu kepala dapat dilipat, status sub-agen naik dari bukti balasan kepala, Resume tidak menghidupkan SWARM lama.",
      "zh": "SWARM board fix: wider panel, collapsible head cards, evidence-based subagent status.",
      "ja": "SWARM board fix: wider panel, collapsible head cards, evidence-based subagent status."
    }
  ]
},
{
  "version": "2.1.1-beta.11",
  "date": "2026-12-20",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Fix: the main sidebar panel button now folds the sidebar to an icon rail and back at any desktop width, widening the Grup Chat timeline; the choice persists across restarts.",
      "vi": "Perbaikan: tombol panel sidebar utama sekarang melipat sidebar menjadi rail ikon dan membukanya lagi di semua lebar desktop; pilihan tersimpan setelah restart.",
      "zh": "Fix: main sidebar panel button folds/unfolds at any desktop width and persists.",
      "ja": "Fix: main sidebar panel button folds/unfolds at any desktop width and persists."
    }
  ]
},
{
  "version": "2.1.1-beta.10",
  "date": "2026-12-20",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Grup Chat member inbox: open Juno/Baxter/Pepper/Merlin/Pax subthreads to see who chats or assigns each member, with sender/direction/search filters; main sidebar folds to an icon rail to widen the chat area.",
      "vi": "Grup Chat: inbox per anggota dengan filter pengirim/arah/pencarian; sidebar utama dapat dilipat menjadi rail ikon.",
      "zh": "Grup Chat member inbox with sender/direction/search filters; main sidebar folds to an icon rail.",
      "ja": "Grup Chat member inbox with sender/direction/search filters; main sidebar folds to an icon rail."
    }
  ]
},
{
  "version": "2.1.1-beta.9",
  "date": "2026-12-20",
  "bytes": null,
  "sha256": null,
  "url": null,
  "notes": [
    {
      "en": "Grup Chat blueprint: @all calls every member, Bekukan Grup stops all tasks, per-group drafts, deduplication and loop budget, work items with evidence gate, Papan Kendala, artifacts/patch attachments, structured handoff context, and a dominant timeline with inspector tabs.",
      "vi": "Grup Chat blueprint: @all, Bekukan Grup, draft per grup, deduplikasi, work item dengan gerbang bukti, Papan Kendala, artefak, konteks handoff, timeline dominan.",
      "zh": "Grup Chat blueprint: @all, freeze group, per-group drafts, deduplication, work items, blockers, artifacts, dominant timeline.",
      "ja": "Grup Chat blueprint: @all, freeze group, per-group drafts, deduplication, work items, blockers, artifacts, dominant timeline."
    }
  ]
},
{
  "version": "2.1.1-beta.8",
  "date": "2026-12-20",
  "bytes": 176209507,
  "sha256": "867DC0628AE77F3D5B40D921E8F92473BC786B01AB35181FCDE9EFCE35418F75",
  "url": "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.8/Muse4AI-2.1.1-beta.8-Setup-win-x64.exe",
  "notes": [
    {
      "en": "Grup Chat fix: a quoted handoff line in Redy's instruction no longer direct-tags its target, so members no longer work twice.",
      "vi": "Perbaikan Grup Chat: baris handoff dalam instruksi tidak lagi membuat tugas langsung dobel.",
      "zh": "Grup Chat fix: quoted handoff lines no longer create duplicate direct tasks.",
      "ja": "Grup Chat fix: quoted handoff lines no longer create duplicate direct tasks."
    }
  ]
},
{
  "version": "2.1.1-beta.7",
  "date": "2026-12-20",
  "bytes": 176209485,
  "sha256": "4E3E4A10D0BBCF2431527AC40B455BE01D702BA4D8012F8A9607ABE070D67390",
  "url": "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.7/Muse4AI-2.1.1-beta.7-Setup-win-x64.exe",
  "notes": [
    {
      "en": "Grup Chat team workspace: tag employees, replies and CLAIM/Bekerja/DONE/Gagal cards return to a persistent timeline, structured handoffs between members, Papan Gotong Royong, and workflow rules.",
      "vi": "Grup Chat: tag employee, balasan dan status CLAIM/Bekerja/DONE/Gagal kembali ke timeline persisten, handoff terstruktur antaranggota, Papan Gotong Royong, dan aturan workflow.",
      "zh": "Grup Chat team workspace with employee tags, persistent timeline, structured handoffs, and workflow rules.",
      "ja": "Grup Chat team workspace with employee tags, persistent timeline, structured handoffs, and workflow rules."
    }
  ]
},
{
  "version": "2.1.1-beta.6",
  "date": "2026-12-20",
  "bytes": 176172924,
  "sha256": "457A93873E768268CE0C249FE8AE1362524F5FFAB5191A62C4B614218D802047",
  "url": "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.6/Muse4AI-2.1.1-beta.6-Setup-win-x64.exe",
  "notes": [
    {
      "en": "Fork update fix: Check now follows the GitHub release redirect instead of cancelling it, and only accepts the final asset host.",
      "vi": "Ban fork sua cap nhat: Check now theo redirect GitHub thay vi huy, va chi chap nhan host asset cuoi.",
      "zh": "Fork update fix: Check now follows the GitHub release redirect instead of cancelling it.",
      "ja": "Fork update fix: Check now follows the GitHub release redirect instead of cancelling it."
    }
  ]
},
{
  "version": "2.1.1-beta.5",
  "date": "2026-12-20",
  "bytes": 176173451,
  "sha256": "063C0C96C2F56164492C5C0065B16E642138F5886C2CE64087E41AE8608F6DB3",
  "url": "https://github.com/redyrn/muse4ai/releases/download/v2.1.1-beta.5/Muse4AI-2.1.1-beta.5-Setup-win-x64.exe",
  "notes": [
    {
      "en": "Fork release: Server Login, Android Operator, and in-app updates directly from redyrn/muse4ai.",
      "vi": "Ban fork: Server Login, Android Operator va cap nhat trong app truc tiep tu redyrn/muse4ai.",
      "zh": "Fork release: Server Login, Android Operator, and in-app updates directly from redyrn/muse4ai.",
      "ja": "Fork release: Server Login, Android Operator, and in-app updates directly from redyrn/muse4ai."
    }
  ]
},
{
  "version": "2.1.1-beta.4",
  "date": "2026-12-19",
  "bytes": 176172446,
  "sha256": "72CB1B61F23A186EAA2AEC7A29B09D66BDB5CD696D24231C431A829A263F6428",
  "url": "/__l5e/assets-v1/104ee8e7-607f-41c3-9d18-66ab2c0acdbd/muse4ai-setup-win-x64.exe",
  "linux": {
    "url": "/__l5e/assets-v1/2f5c9f7d-da84-41e0-a49c-2645307fdf0f/muse4ai-linux-x64.tar.gz",
    "bytes": 139398207,
    "sha256": "bfc25c5fa923320bf9a137f900bbe01711bc3acde50d917bc889ac0e438ed340"
  },
  "mac": {
    "url": "/__l5e/assets-v1/629ec2c4-00ae-4e06-8604-fae78457d8be/muse4ai-mac-arm64.zip",
    "bytes": 135629539,
    "sha256": "4144e1c1fdc1dd2b0607d16c9f0b91e3536da65badcd0caa53eb37b267f789db"
  },
  "notes": [
    {
      "en": "Thanks to samniu: an experimental macOS build for Apple silicon (PR #33) — an unsigned zip with an install script — and an opt-in direct connection for an account that should not use a proxy (PR #34). No account goes out without a proxy unless you add that entry in Settings › Proxy and choose it for that account.",
      "vi": "Cảm ơn samniu: bản macOS thử nghiệm cho máy Mac chip Apple (PR #33) — gói zip chưa ký số kèm tệp cài — và kết nối trực tiếp tuỳ chọn cho tài khoản không cần proxy (PR #34). Không tài khoản nào ra mạng thiếu proxy, trừ khi bạn tự thêm mục đó trong Cài đặt › Proxy và chọn nó cho tài khoản ấy.",
      "zh": "感谢 samniu：适用于 Apple 芯片的 macOS 实验版（PR #33）——未签名的 zip，附带安装脚本——以及为不需要代理的账号提供的可选直连（PR #34）。除非你在“设置 › 代理”中自行添加该条目并为该账号选择它，否则任何账号都不会在没有代理的情况下联网。",
      "ja": "samniuに感謝します。Appleシリコン向けのmacOS試験版（PR #33。未署名のzipとインストールスクリプト）と、プロキシを使わないアカウント向けのオプトインの直接接続（PR #34）が加わりました。「設定 › プロキシ」でその項目を自分で追加し、そのアカウントに選ばない限り、プロキシなしで通信するアカウントはありません。"
    },
    {
      "en": "Thanks to cmaguire001 (PR #35): the muse4ai wait and muse4ai task commands show the options Muse offers, and muse4ai reply CODE --pick N answers with one of them.",
      "vi": "Cảm ơn cmaguire001 (PR #35): lệnh muse4ai wait và muse4ai task hiện các lựa chọn Muse đưa ra, và muse4ai reply MÃ --pick N trả lời bằng một trong các lựa chọn đó.",
      "zh": "感谢 cmaguire001（PR #35）：muse4ai wait 和 muse4ai task 命令会显示 Muse 给出的选项，muse4ai reply CODE --pick N 可用其中一项作答。",
      "ja": "cmaguire001に感謝します（PR #35）。muse4ai wait と muse4ai task コマンドがMuseの提示した選択肢を表示し、muse4ai reply CODE --pick N でそのうちの1つを選んで返信できます。"
    },
    {
      "en": "Thanks to eltociear for the Japanese README (PR #15), Edson-Edwin for the guide's glossary fix (PR #21) and lunar-me for wording fixes (PR #7, #8, #9). Nine library updates, including Electron 45.7.0 (PR #32).",
      "vi": "Cảm ơn eltociear với README tiếng Nhật (PR #15), Edson-Edwin với bản sửa bảng thuật ngữ trong Hướng dẫn (PR #21) và lunar-me với các chỗ sửa câu chữ (PR #7, #8, #9). Cập nhật chín thư viện, trong đó có Electron 45.7.0 (PR #32).",
      "zh": "感谢 eltociear 贡献日文 README（PR #15）、Edson-Edwin 修复指南术语表（PR #21）以及 lunar-me 的措辞修正（PR #7、#8、#9）。更新了九个库，包括 Electron 45.7.0（PR #32）。",
      "ja": "日本語READMEを提供してくれたeltociear（PR #15）、ガイドの用語集を修正してくれたEdson-Edwin（PR #21）、文言を直してくれたlunar-me（PR #7、#8、#9）に感謝します。Electron 45.7.0を含む9つのライブラリを更新しました（PR #32）。"
    },
    {
      "en": "Unsigned Windows EXE/ZIP; the Linux x64 archive and the macOS zip are experimental. Every release's macOS zip is built, installed, started and quit on a macOS 15 machine; signing in to the real Muse on a Mac has not been tested by us.",
      "vi": "EXE/ZIP Windows chưa ký số; gói Linux x64 và gói zip macOS là bản thử nghiệm. Gói macOS của mỗi bản phát hành được dựng, cài, mở và thoát trên một máy macOS 15; đăng nhập Muse thật trên Mac thì chúng tôi chưa thử.",
      "zh": "Windows EXE/ZIP 未签名；Linux x64 压缩包和 macOS zip 为实验版。每个版本的 macOS zip 都会在一台 macOS 15 机器上构建、安装、启动并退出；在 Mac 上登录真正的 Muse，我们尚未测试。",
      "ja": "Windows EXE/ZIPは未署名で、Linux x64アーカイブとmacOS zipは実験版です。各リリースのmacOS zipは、macOS 15のマシンでビルド、インストール、起動、終了まで確認しています。Macで実際のMuseにサインインする検証は、私たちはまだ行っていません。"
    }
  ]
},
{
  "version": "2.1.1-beta.3",
  "date": "2026-12-18",
  "bytes": 176265535,
  "sha256": "6536C9A36A402CA13D631B0F22BB0862FCFEF9AFCE518FACED963357951BBD06",
  "url": "/__l5e/assets-v1/186b4959-5c2d-43ea-8412-521cec3297ed/muse4ai-setup-win-x64.exe",
  "linux": {
    "url": "/__l5e/assets-v1/525ae040-bd6a-493f-b159-842d2b6ef4a3/muse4ai-linux-x64.tar.gz",
    "bytes": 139577638,
    "sha256": "3b7dfb75066963c10f3886cc49157e1b58e873f0025c3dfdf842ab7f96156e31"
  },
  "notes": [
    {
      "en": "Thanks to samniu for PR #30: Settings → API & agent refreshes when an agent requests connection, showing the confirmation code without reopening the page.",
      "vi": "Cảm ơn samniu với PR #30: Cài đặt → API & agent tự làm mới khi agent xin kết nối, hiện mã xác nhận mà không cần mở lại trang.",
      "zh": "感谢 samniu 的 PR #30：代理请求连接时，“设置 → API 与代理”会自动刷新，无需重新打开页面即可显示确认码。",
      "ja": "PR #30を提供してくれたsamniuに感謝します。エージェントが接続を要求すると「設定 → APIとエージェント」が更新され、ページを開き直さずに確認コードが表示されます。"
    },
    {
      "en": "Unanswered connection requests disappear when their ten-minute lifetime expires; the connected-app list also refreshes when a connection is closed for token reuse. Includes all beta.2 Muse follow-up and remembered-login fixes.",
      "vi": "Yêu cầu kết nối chưa trả lời tự biến mất khi hết hạn mười phút; danh sách ứng dụng cũng cập nhật khi kết nối bị đóng do token dùng lại. Giữ mọi sửa Muse hỏi lại và đăng nhập đã nhớ của beta.2.",
      "zh": "未答复的连接请求在十分钟有效期结束后自动消失；因令牌重复使用而关闭连接时，已连接应用列表也会刷新。包含 beta.2 的 Muse 后续回复和记忆账号登录修复。",
      "ja": "未回答の接続要求は10分の有効期間後に消えます。トークンの再利用で接続が閉じられた際も接続済みアプリ一覧を更新します。beta.2のMuse追加返信と記憶済みログインの修正も含みます。"
    },
    {
      "en": "Unsigned Windows EXE/ZIP and experimental Linux x64 archive. No macOS package or CLI expansion in this release; separate community contributions remain under review when submitted.",
      "vi": "EXE/ZIP Windows chưa ký số và gói Linux x64 thử nghiệm. Bản này chưa có gói Mac hay mở rộng CLI; đóng góp cộng đồng riêng sẽ được kiểm khi gửi PR.",
      "zh": "提供未签名的 Windows EXE/ZIP 和实验性 Linux x64 压缩包。本版本没有 macOS 安装包或 CLI 扩展；其他社区贡献将在提交 PR 后审查。",
      "ja": "未署名のWindows EXE/ZIPと実験的なLinux x64アーカイブを提供します。この版にMac用パッケージやCLI機能拡張はありません。別のコミュニティ貢献はPR提出後に確認します。"
    }
  ]
},
{
  "version": "2.1.1-beta.2",
  "date": "2026-12-17",
  "bytes": 176261851,
  "sha256": "160539A1541E085710B98D81B7B192974BEAB0971422771DA8CDE04CDF08A117",
  "url": "/__l5e/assets-v1/ec7b1e7e-2b9d-49f2-bb87-2676a8f6fc92/muse4ai-setup-win-x64.exe",
  "linux": {
    "url": "/__l5e/assets-v1/367c4e20-56b7-43b2-a328-9a3bd74a02f8/muse4ai-linux-x64.tar.gz",
    "bytes": 139572809,
    "sha256": "8545bb3c5a8f065fb09a075dc20e1c893f5898ee74fa76243e2aa364bc729e3d"
  },
  "notes": [
    {
      "en": "Muse option widgets are returned as verified labels to the app and API/MCP agents. Choose a label or send your own answer in the same conversation. Media replies keep their text and choices even when no file was returned; this does not guarantee a video when Muse reports provider or region limits.",
      "vi": "Nút lựa chọn Muse được trả thành nhãn có kiểm tra cho app và agent API/MCP. Chọn nhãn hoặc gửi câu trả lời riêng trong cùng hội thoại. Việc ảnh/video giữ lời trả lời và lựa chọn ngay cả khi chưa có tệp; không bảo đảm tạo video khi Muse báo giới hạn nhà cung cấp hoặc vùng.",
      "zh": "Muse 选项以经过验证的标签返回给应用及 API/MCP 代理。可选择标签或在同一对话中发送自己的回答。即使未返回文件，媒体任务也保留文本和选项；Muse 报告供应商或地区限制时，不保证生成视频。",
      "ja": "Museの選択肢を検証済みラベルとしてアプリとAPI/MCPエージェントに返します。ラベルまたは自分の回答を同じ会話に送れます。ファイルが返らなくてもメディアタスクの文章と選択肢を保持します。提供元や地域の制限がある場合、動画生成は保証しません。"
    },
    {
      "en": "Per-task automatic follow-up is off by default. Opt in to let Muse choose within the original request, at most six additional turns in the same conversation. The counter survives restarting. Real Muse verification completed a two-turn lighting choice; six-turn limits, cancellation and restart were tested separately. Plain-text questions without structured options still need a person or external agent to reply.",
      "vi": "Tự quyết theo từng việc mặc định tắt. Bật để Muse chọn trong phạm vi đề bài gốc, tối đa sáu lượt mới cùng hội thoại; bộ đếm giữ khi mở lại app. Muse thật đã hoàn tất việc chọn ánh sáng qua hai lượt; giới hạn sáu lượt, huỷ và khởi động lại đã kiểm riêng. Câu hỏi chỉ có chữ, không có lựa chọn có cấu trúc, vẫn cần người dùng hoặc agent ngoài trả lời.",
      "zh": "每项任务的自动后续回复默认关闭。启用后，Muse 在原始请求范围内选择，同一对话最多增加六轮，重启后保留计数。真实 Muse 已完成两轮灯光选择；六轮上限、取消和重启另有测试。没有结构化选项的纯文本问题仍需用户或外部代理回答。",
      "ja": "タスクごとの自動追加返信は初期状態でオフです。有効にすると元の依頼の範囲内でMuseが選び、同じ会話で最大6回追加返信します。再起動後も回数を保持します。実際のMuseで2往復の照明選択を確認しました。6回の上限、キャンセル、再起動は別途テスト済みです。構造化された選択肢のない文章だけの質問は、ユーザーまたは外部エージェントの返信が必要です。"
    },
    {
      "en": "Includes the large-reference and remembered-login fixes from beta.1. Real Windows login recovery used one click and verified the session; passwords and verification remain user-controlled. Updated desktop dependencies passed the vulnerability audit. Unsigned Windows EXE/ZIP and experimental Linux x64 archive; no macOS package is announced.",
      "vi": "Bao gồm sửa ảnh tham chiếu lớn và đăng nhập đã nhớ của beta.1. Kiểm thật Windows đã tự bấm một lần và xác minh phiên; mật khẩu và xác minh vẫn do người dùng xử lý. Phụ thuộc desktop đã cập nhật và qua kiểm lỗ hổng. EXE/ZIP Windows chưa ký số, Linux x64 thử nghiệm; chưa công bố bản Mac.",
      "zh": "包含 beta.1 的大参考图和记忆账号登录修复。Windows 实测通过一次点击恢复登录并验证会话；密码和身份验证仍由用户处理。桌面依赖已更新并通过漏洞检查。提供未签名的 Windows EXE/ZIP 和实验性 Linux x64 压缩包；尚未发布 macOS 软件包。",
      "ja": "beta.1の大きな参照画像と記憶済みログインの修正を含みます。Windows実測では1回のクリックでログインを復帰し、セッションを確認しました。パスワードと本人確認はユーザーが行います。デスクトップ依存関係を更新し、脆弱性検査を通過しました。未署名のWindows EXE/ZIPと実験的なLinux x64アーカイブを提供します。Mac版はまだ公開していません。"
    }
  ]
},
  {
    version: "2.1.1-beta.1",
    date: "2026-12-17",
    bytes: 176250743,
    sha256: "FBBED1C8CD6F0F356A170763C73641E680B3FA07C7DDFEB69FA24BB38D244338",
    url: "/__l5e/assets-v1/d4fa1173-2a41-4384-bc21-312f8d0a4c12/muse4ai-setup-win-x64.exe",
    linux: {
      url: "/__l5e/assets-v1/207d2677-18b6-4ed4-92cd-099514e25d86/muse4ai-linux-x64.tar.gz",
      bytes: 139559669,
      sha256: "4fdfecf01f0ac2fc67e140f8a1b6863e31d3185bc60af119d732e266ee82a438",
    },
    notes: [
      {
        en: "Large PNG/JPEG references are resized to fit Muse's direct channel without changing the original file. Live Windows checks produced videos from 5 MB and 7.49 MB inputs. A video showing only its cover is no longer immediately rejected as an image; the page is reopened once before a bounded review handoff.",
        vi: "Ảnh tham chiếu PNG/JPEG lớn được thu cho vừa kênh trực tiếp của Muse, không đổi tệp gốc. Kiểm thật trên Windows đã tạo video từ ảnh 5 MB và 7,49 MB. Video mới hiện ảnh bìa không còn bị kết luận ngay là ảnh; app mở lại trang một lần trước khi hết thời gian và chuyển Cần xem.",
        zh: "较大的 PNG/JPEG 参考图会缩小以符合 Muse 直连通道的限制，原始文件保持不变。Windows 实测已从 5 MB 和 7.49 MB 的图片生成视频。仅显示封面的视频不会立即被判定为图片；应用会重新打开页面一次，超时后交由用户检查。",
        ja: "大きなPNG/JPEG参照画像は、元のファイルを変更せずにMuseの直接接続に収まるよう縮小します。Windowsで5 MBと7.49 MBの画像から動画を生成できました。表紙だけ表示された動画を直ちに画像と判定せず、ページを一度開き直し、制限時間後は確認待ちにします。",
      },
      {
        en: "After a session expires, the app attempts Log in once only when Muse offers one remembered account. Passwords, verification and account switching remain user-controlled. Two signed-out accounts correctly handed back to the user when no remembered-login offer was available; successful automatic recovery still needs live verification.",
        vi: "Khi hết phiên, app thử Log in đúng một lần nếu Muse đưa ra một tài khoản đã nhớ. Mật khẩu, xác minh và đổi tài khoản vẫn do người dùng xử lý. Hai tài khoản hết phiên đã được trả lại cho người dùng đúng khi không có thẻ đăng nhập đã nhớ; trường hợp tự vào thành công còn cần kiểm thật.",
        zh: "会话过期后，只有当 Muse 显示一个已记住的账号时，应用才会尝试登录一次。密码、验证和切换账号仍由用户处理。两个已退出登录的账号在没有可用登录卡片时正确交回用户处理；自动恢复成功的场景仍需实测。",
        ja: "セッション切れ後、Museが記憶済みアカウントを一つ表示した場合に限り、ログインを一度試します。パスワード、本人確認、アカウント切り替えはユーザーが行います。記憶済みログインの提示がない二つのアカウントは正しくユーザーに引き継がれました。自動復帰に成功するケースは実環境での確認が必要です。",
      },
      {
        en: "Unsigned Windows EXE and ZIP, plus experimental Linux x64 archive. Native Muse option buttons and per-task autonomous follow-up are not included in this release.",
        vi: "Có EXE và ZIP Windows chưa ký số, cùng gói Linux x64 thử nghiệm. Bản này chưa có nút lựa chọn Muse và tự quyết theo từng việc.",
        zh: "提供未签名的 Windows EXE、ZIP 和实验性 Linux x64 压缩包。本版本尚不包含 Muse 原生选项按钮和每项任务的自动后续回复。",
        ja: "未署名のWindows EXEとZIP、実験的なLinux x64アーカイブを提供します。この版にはMuseの選択肢ボタンとタスク単位の自律的な追加返信は含まれていません。",
      },
    ],
  },
  {
  "version": "2.1.0-beta.4",
  "date": "2026-12-15",
  "bytes": 176240355,
  "sha256": "35DBEDEA0348BD9932027436D29D54DA0096B059BCD06FDCFD938A64D9B19C28",
  "url": "/__l5e/assets-v1/f6d2bf11-62d6-4ebe-ac77-518e7770d8c8/muse4ai-setup-win-x64.exe",
  "linux": {
    "url": "/__l5e/assets-v1/cb477c49-5679-4c81-b2d2-26c4d3446cc5/muse4ai-linux-x64.tar.gz",
    "bytes": 139543520,
    "sha256": "2164ab0c7e3464a4c44f21c49ce06787cbcc87f290397975b1ca16ca66eaaf23"
  },
  "notes": [
    {
      "en": "Simplified Chinese and Japanese join English and Vietnamese across the app, website and built-in guide. Choose your language in setup or change it in Settings; updating keeps your saved language and local data.",
      "vi": "Tiếng Trung giản thể và tiếng Nhật được thêm bên cạnh Anh và Việt trên app, website và hướng dẫn tích hợp. Chọn ngôn ngữ trong bộ cài hoặc đổi ở Cài đặt; cập nhật giữ lựa chọn đã lưu và dữ liệu trên máy.",
      "zh": "应用、网站和内置指南新增简体中文和日语，保留英语与越南语。可在安装程序中选择语言，或在设置中更改；更新会保留已保存的语言和本地数据。",
      "ja": "アプリ、ウェブサイト、内蔵ガイドに簡体字中国語と日本語を追加しました。英語とベトナム語も引き続き使えます。インストーラーまたは設定で言語を選択できます。更新時は保存した言語とローカルデータを保持します。"
    },
    {
      "en": "The built-in Muse account browser sends the interface language to websites. External pages may still follow the language saved in your Muse account. Screenshots and sample films on the Chinese and Japanese pages currently use English.",
      "vi": "Trình duyệt tài khoản Muse tích hợp gửi ngôn ngữ giao diện đến website. Trang ngoài vẫn có thể ưu tiên ngôn ngữ đã lưu trong tài khoản Muse. Ảnh hướng dẫn và phim minh hoạ trên trang Trung/Nhật tạm dùng bản tiếng Anh.",
      "zh": "内置 Muse 账号浏览器会向网站发送界面语言。外部页面仍可能优先使用 Muse 账号中保存的语言。中文和日语页面目前使用英文截图与示例视频。",
      "ja": "内蔵Museアカウントブラウザーは、ウェブサイトにインターフェースの言語を送信します。外部ページではMuseアカウントに保存された言語が優先される場合があります。中国語・日本語ページのスクリーンショットとサンプル動画は、現在英語版を使用しています。"
    },
    {
      "en": "Thanks to BlindTechLab for the Simplified Chinese contribution in PR #25. Japanese translations received automated checks and a wording review, but have not been reviewed by a native speaker. Community corrections are welcome.",
      "vi": "Cảm ơn BlindTechLab đã đóng góp tiếng Trung giản thể trong PR #25. Bản dịch Nhật đã được kiểm tự động và hiệu đính câu chữ, nhưng chưa có người bản ngữ duyệt. Mọi góp ý từ cộng đồng đều được hoan nghênh.",
      "zh": "感谢 BlindTechLab 在 PR #25 中贡献简体中文翻译。日语翻译经过自动检查和文字校对，但尚未由母语使用者审核。欢迎社区提出修正建议。",
      "ja": "PR #25で簡体字中国語の翻訳を提供してくださったBlindTechLabに感謝します。日本語訳は自動チェックと表現の見直しを行いましたが、日本語母語話者によるレビューはまだありません。コミュニティからの修正提案を歓迎します。"
    }
  ]
},
  {
    version: "2.1.0-beta.3",
    date: "2026-12-08",
    bytes: 175060587,
    sha256: "C44E8275B99687E57A81238B4FB2DFA8CE1BA3115135CE62E0DC649D609A11C8",
    url: "/__l5e/assets-v1/ad6c4be7-6be6-4dbe-be7c-cd30147101a2/muse4ai-setup-win-x64.exe",
    linux: {
      url: "/__l5e/assets-v1/b483131a-eb09-4d43-8a47-e524904a81d7/muse4ai-linux-x64.tar.gz",
      bytes: 138385198,
      sha256: "22db47e9a8b5f94deba96d55c0b392dec4a9e2aa0779045d0aa0b0c746ff8634",
    },
    notes: [
      { en: "Adding or opening an account behind a proxy that does not answer no longer looks like nothing happened or shows a blank window. The Muse window opens straight away and, if the page cannot load, explains that the proxy failed, what to check and offers Try again. The app never switches to a direct connection on its own.", vi: "Thêm hoặc mở một tài khoản dùng proxy không phản hồi không còn trông như không có gì xảy ra hay hiện cửa sổ trắng. Cửa sổ Muse mở ngay và, nếu trang không tải được, báo rõ proxy bị lỗi, cần kiểm gì và có nút Thử lại. App không bao giờ tự chuyển sang kết nối trực tiếp." },
      { en: "The account and its proxy are now marked as having a proxy error, with a notice in English or Vietnamese, instead of the sign-in ending silently.", vi: "Tài khoản và proxy của nó giờ được đánh dấu lỗi proxy, kèm thông báo tiếng Việt hoặc tiếng Anh, thay vì luồng đăng nhập kết thúc lặng lẽ." },
      { en: "Settings › Proxies: tick several proxies, then Check selected or Delete selected. Deleting stops before removing anything if one of them is serving a busy account.", vi: "Cài đặt › Proxy: tích chọn nhiều proxy rồi Kiểm đã chọn hoặc Xoá đã chọn. Lệnh xoá dừng trước khi xoá bất cứ thứ gì nếu một proxy đang phục vụ tài khoản đang bận." },
      { en: "Updating from 2.1.0-beta.2 keeps your accounts, employees, queue and library, and you can still go back from Settings › About.", vi: "Cập nhật từ 2.1.0-beta.2 vẫn giữ tài khoản, nhân viên, hàng chờ và thư viện của bạn, và vẫn quay lại bản trước được trong Cài đặt › Giới thiệu." },
    ],
  },
  {
    version: "2.1.0-beta.2",
    date: "2026-12-07",
    bytes: 175053033,
    sha256: "97D0AF758F3D8B8A08CD248A65983C425D002FC1EDBD084EAD28C209CAFD9A9B",
    url: "/__l5e/assets-v1/6fb8a21c-fb8d-4cee-b525-001b061ae081/muse4ai-setup-win-x64.exe",
    linux: {
      url: "/__l5e/assets-v1/4a6b1e63-b8f0-4719-825e-3393bc8594eb/muse4ai-linux-x64.tar.gz",
      bytes: 138374086,
      sha256: "54d4ab011b7725c0b12617200860dbe248b4bf82864a92c2a8b0882d5d6ea93d",
    },
    notes: [
      { en: "For AI agents: an agent can now tidy up after itself. With DELETE /v1/assets/{id} or the MCP tool muse_delete_output, a key or a connected app moves a result it created to your computer's Recycle Bin. Nothing is erased for good: you can put the file back from the Recycle Bin, and the task stays in the queue.", vi: "Cho AI agent: agent giờ tự dọn được phần mình tạo ra. Với DELETE /v1/assets/{id} hoặc công cụ MCP muse_delete_output, một khoá hay một ứng dụng đã kết nối chuyển kết quả do chính nó tạo vào Thùng rác của máy bạn. Không có gì bị xoá hẳn: bạn lấy lại tệp từ Thùng rác được, và việc vẫn nằm trong Hàng chờ." },
      { en: "An agent can only remove its own results. Files made by another key, by you in the app or by an employee's task are out of its reach, and so is a video that a running extension chain still needs. No new permission is added: this is part of “create”, and a read-only key cannot do it.", vi: "Agent chỉ bỏ được kết quả của chính nó. Tệp do khoá khác tạo, do bạn tạo trong app hay của việc giao cho nhân viên đều nằm ngoài tầm với, và video mà một chuỗi kéo dài đang chạy còn cần cũng vậy. Không thêm quyền mới: việc này thuộc quyền “tạo”, khoá chỉ xem không làm được." },
      { en: "Settings › API & agent › API call log now shows the name of a connected app on each of its calls instead of “—”, so you can see who created or removed what.", vi: "Cài đặt › API & agent › Nhật ký gọi API giờ ghi tên ứng dụng đã kết nối ở từng lời gọi của nó thay cho dấu “—”, để bạn biết ai đã tạo hay bỏ thứ gì." },
      { en: "Updating from 2.1.0-beta.1 keeps your accounts, employees, queue and library. This version does not change the app's data, so you can still go back to 2.1.0-beta.1 from Settings › About.", vi: "Cập nhật từ 2.1.0-beta.1 vẫn giữ tài khoản, nhân viên, hàng chờ và thư viện của bạn. Bản này không đổi dữ liệu của app, nên bạn vẫn quay lại 2.1.0-beta.1 được trong Cài đặt › Giới thiệu." },
    ],
  },
  {
    version: "2.1.0-beta.1",
    date: "2026-12-07",
    bytes: 174920148,
    sha256: "939939A16E0E8AD03322727FF572160E31C17C6A0B6AF6B8B7A05BE22080C109",
    url: "/__l5e/assets-v1/731a4e8a-ed35-4cc1-9e5c-aeb355f5bb49/muse4ai-setup-win-x64.exe",
    linux: {
      url: "/__l5e/assets-v1/43f1cfb1-9991-4bba-bba4-94b4152422f6/muse4ai-linux-x64.tar.gz",
      bytes: 137998343,
      sha256: "c17e7a694efb2299443391b2f1b706979075985fc1efc907e8d4ab569641f863",
    },
    notes: [
      { en: "New: Muse employees. Give the identity, memory and skills that live in a Muse account a name, and Muse4AI keeps a copy of them on your computer: backups you can restore, files you can read and edit, and a ZIP you can export or import.", vi: "Mới: Nhân viên Muse. Đặt tên cho phần danh tính, bộ nhớ và skill đang nằm trong một tài khoản Muse, Muse4AI giữ một bản trên máy bạn: có bản sao lưu để khôi phục, có tệp để xem và sửa, có gói ZIP để xuất hoặc nhập." },
      { en: "Assign tasks to an employee and follow each one by its task code (such as V-0001): status, result, follow-up messages in the same conversation, cancel and run again. One employee can work on several tasks at once, up to the account's “Maximum concurrent jobs” setting (1–20, default 10).", vi: "Giao việc cho nhân viên và theo dõi từng việc bằng mã việc (ví dụ V-0001): trạng thái, kết quả, nhắn tiếp trong cùng hội thoại, huỷ và chạy lại. Một nhân viên làm được nhiều việc cùng lúc, tối đa bằng mục “Tối đa việc cùng lúc” của tài khoản (1–20, mặc định 10)." },
      { en: "Move an employee to another of your Muse accounts in seven checked steps: the target account is backed up first, you choose Load on top or Clean, then load, every file is read back and compared, and you can undo. Old conversations stay in the old account. This is for moving your own work between your own accounts, not for getting around Muse's limits or terms.", vi: "Chuyển nhân viên sang một tài khoản Muse khác của bạn qua bảy bước có kiểm: tài khoản đích được sao lưu trước, bạn chọn Nạp thêm hoặc Làm sạch rồi nạp, từng tệp được đọc lại và so khớp, và có thể hoàn tác. Hội thoại cũ ở lại tài khoản cũ. Tính năng này để chuyển việc của chính bạn giữa các tài khoản của bạn, không phải để vượt hạn mức hay điều khoản của Muse." },
      { en: "For AI agents: new REST routes and MCP tools for employees and tasks, behind a separate “staff” permission that you grant per key or per connected app, plus a muse4ai command line for Windows and Linux.", vi: "Cho AI agent: thêm tuyến REST và công cụ MCP cho nhân viên và việc, nằm sau một quyền “staff” riêng do bạn cấp cho từng khoá hoặc từng ứng dụng kết nối; kèm dòng lệnh muse4ai cho Windows và Linux." },
      { en: "An experimental Linux build (x64, tar.gz) is now on the download page. It is the same app; signing in to Muse on Linux needs a screen and has not been tested by us with the real Muse yet.", vi: "Trang tải về giờ có bản Linux thử nghiệm (x64, tar.gz). Đây vẫn là app đó; đăng nhập Muse trên Linux cần màn hình và chúng tôi chưa thử với Muse thật." },
      { en: "Accounts whose Muse machine was asleep no longer pause themselves after a few failed connections: the app wakes the machine, waits for it, and replaces a hidden Muse page that failed to load when the app started.", vi: "Tài khoản có máy Muse đang ngủ không còn tự tạm dừng sau vài lần kết nối hỏng: app đánh thức máy, chờ máy sẵn sàng và thay trang Muse ẩn bị tải hỏng lúc app khởi động." },
      { en: "Connecting an agent without a key (OAuth) no longer stops with 403 on the approval page. MCP clients now get caching hints for the tool list, and the app's built-in browser engine is updated to Electron 45.5.0.", vi: "Kết nối agent không cần khoá (OAuth) không còn dừng với lỗi 403 ở trang đồng ý. Ứng dụng MCP giờ nhận gợi ý lưu đệm cho danh sách công cụ, và lõi trình duyệt bên trong app được cập nhật lên Electron 45.5.0." },
      { en: "Updating keeps your accounts, queue and library. The first start upgrades the app's data once and makes a backup first; after that, “go back to the previous version” is not offered for 2.0.0-beta.35, because that version cannot read the upgraded data.", vi: "Cập nhật vẫn giữ tài khoản, hàng chờ và thư viện của bạn. Lần mở đầu tiên app nâng cấp dữ liệu một lần và sao lưu trước; sau đó mục “quay lại bản trước” không hiện cho 2.0.0-beta.35 vì bản đó không đọc được dữ liệu đã nâng cấp." },
    ],
  },
  {
    version: "2.0.0-beta.35",
    date: "2026-11-10",
    bytes: 171759492,
    sha256: "D485A6A635257183DC7821E4636B7472242017E06A54FA71C0DDB59F6A519151",
    url: "/__l5e/assets-v1/aace6d3f-c440-4263-9bf4-9c29845d0207/muse4ai-setup-win-x64.exe",
    notes: [
      { en: "When one Muse account cannot connect, new jobs now go to your healthy accounts first. A job that has not been sent yet waits at most about a minute and a half, then moves to another account by itself — no more jobs stuck on “Preparing”.", vi: "Khi một tài khoản Muse không kết nối được, việc mới giờ được giao cho các tài khoản khoẻ trước. Việc chưa gửi đi chỉ chờ tối đa khoảng một phút rưỡi rồi tự chuyển sang tài khoản khác — không còn kẹt ở “Đang chuẩn bị”." },
      { en: "For AI agents: the REST API now also accepts request_id in the body (same as MCP), so one recipe works on both.", vi: "Cho AI agent: cổng REST giờ cũng nhận request_id trong nội dung gửi (giống MCP), một cách gọi dùng được cho cả hai." },
    ],
  },
  {
    version: "2.0.0-beta.34",
    date: "2026-11-06",
    bytes: 171756320,
    sha256: "B59214CAEDCF71C45F68DDC9ADFE0CCD405F8B9F941E07286A561D844B4655C5",
    url: "/__l5e/assets-v1/8670ef65-b3f2-4b3a-a2ec-5ed06c9a2dbb/muse4ai-setup-win-x64.exe",
    notes: [
      { en: "Muse4AI now checks for new versions by itself. When one is out, open Settings › About and choose Download and install: it downloads, checks the file, installs and opens again in about a minute — your accounts, queue and library stay as they are.", vi: "Muse4AI giờ tự kiểm tra bản mới. Khi có bản mới, mở Cài đặt › Giới thiệu và chọn Tải và cài: app tự tải, kiểm tệp, cài rồi mở lại sau khoảng một phút — tài khoản, hàng chờ và thư viện vẫn nguyên." },
      { en: "If a new version gives you trouble, go back to the previous one from the same screen. The app only offers this when that version can still read your data.", vi: "Nếu bản mới có vấn đề, bạn quay lại bản trước ngay trên màn hình đó. App chỉ mời quay lại khi bản đó còn đọc được dữ liệu của bạn." },
      { en: "Muse4AI now appears in Windows Settings › Apps. Uninstalling opens a small window in your language: your image and video library is always kept, and you choose whether to keep accounts and settings for later.", vi: "Muse4AI giờ có trong Cài đặt Windows › Ứng dụng. Khi gỡ, một cửa sổ nhỏ hiện bằng ngôn ngữ của bạn: thư viện ảnh và video luôn được giữ, còn tài khoản và cài đặt thì bạn chọn giữ lại hay xoá." },
      { en: "Pages opened from the Muse window now show each site's own icon on their tabs.", vi: "Các trang mở từ cửa sổ Muse giờ hiện biểu tượng riêng của từng trang trên thẻ tab." },
    ],
  },
  {
    version: "2.0.0-beta.33",
    date: "2026-11-06",
    bytes: 171737324,
    sha256: "C650505DD6BFFC6EDCE6E8ED3FB5843C62412CEDD43E3BCFFAFEF2E6E69C2C48",
    url: "/__l5e/assets-v1/ca7c4aba-2f74-4829-88d3-5a2ea37285d3/muse4ai-setup-win-x64.exe",
    notes: [
      { en: "If Muse4AI is open when you install, setup now closes it for you (the normal way, like choosing Quit) and carries on — no need to quit first.", vi: "Nếu Muse4AI đang mở lúc cài, bộ cài giờ tự đóng app (đóng bình thường, như khi chọn Thoát) rồi cài tiếp — không cần thoát trước nữa." },
      { en: "When setup cannot finish, it now tells you the real reason. It also works on computers where it is started from the newer PowerShell 7.", vi: "Khi không cài xong, bộ cài giờ nói rõ lý do. Bộ cài cũng chạy được trên máy mở nó từ PowerShell 7 đời mới." },
      { en: "A friendlier first screen in the installer, and the app's built-in browser engine (Electron 45.2.1) and other parts are updated to their latest patch releases.", vi: "Màn hình đầu của bộ cài thân thiện hơn; lõi trình duyệt bên trong app (Electron 45.2.1) và các thành phần khác được cập nhật lên bản vá mới nhất." },
    ],
  },
  {
    version: "2.0.0-beta.32",
    date: "2026-11-04",
    bytes: 171775932,
    sha256: "801F598845920E829EEA5AD4C98555F0600938D002AE132FA56AFD9661810274",
    url: null,
    notes: [
      { en: "When adding an account, each proxy now says which accounts already use it. Sharing a proxy is allowed — you just see it clearly.", vi: "Khi thêm tài khoản, mỗi proxy giờ ghi rõ đang dùng cho tài khoản nào. Vẫn dùng chung được — chỉ là nhìn ra rõ ràng." },
      { en: "In the Muse sign-in window, small pop-ups (like a tool's Connect or OAuth step) and links that open a new page now show up — the window itself stays as clean as before.", vi: "Trong cửa sổ đăng nhập Muse, cửa sổ nhỏ (như bước Connect hay OAuth của công cụ) và link mở trang mới giờ hiện được — cửa sổ chính vẫn gọn như cũ." },
    ],
  },
  {
    version: "2.0.0-beta.31",
    date: "2026-11-03",
    bytes: 171741048,
    sha256: "8BC00D84E495EDD18CDDFA3BF6D074F2FAF10FCB090F27308AB271F2A17B8B8A",
    url: null,
    notes: [
      { en: "Settings › API & agent now shows a no-key OAuth setup, and OAuth also works through your own domain, not only the temporary tunnel.", vi: "Cài đặt › API & agent giờ có mục kết nối không cần khoá (OAuth), và OAuth chạy được cả qua tên miền riêng chứ không chỉ đường tunnel tạm." },
    ],
  },
  {
    version: "2.0.0-beta.30",
    date: "2026-11-03",
    bytes: 171746215,
    sha256: "041A799FFE0FAAB007B30A1FEAB0DAA535090F56D9F6EC90D2C8717058CF53AE",
    url: null,
    notes: [
      { en: "Agents can now connect with OAuth: you approve each app by typing the 6-digit code shown in the Muse4AI window, and can disconnect it any time.", vi: "Agent giờ kết nối được bằng OAuth: bạn duyệt từng app bằng mã 6 số hiện trong cửa sổ Muse4AI, và ngắt được bất cứ lúc nào." },
    ],
  },
  {
    version: "2.0.0-beta.29",
    date: "2026-11-03",
    bytes: 171709298,
    sha256: "3BE1ADE96B0A3C235D2BC6D9AB6691B6A22A0B9DC782F5E701BDFA77E3EF600E",
    url: null,
    notes: [
      { en: "The installer now shows the app's own mascot art and friendly bilingual steps — no command window.", vi: "Bộ cài giờ hiện ảnh các bạn mascot của app cùng các bước song ngữ dễ chịu — không còn cửa sổ dòng lệnh." },
      { en: "A video made through HTTP/API can now be extended, and every step follows the video's own path.", vi: "Video tạo qua HTTP/API đã kéo dài được, và mỗi bước đi đúng đường của video nguồn." },
    ],
  },
  {
    version: "2.0.0-beta.28",
    date: "2026-11-03",
    bytes: null,
    sha256: null,
    url: null,
    notes: [
      { en: "Extend always follows the source video's path: agents calling REST or MCP never have to change an account setting.", vi: "Kéo dài luôn đi đúng đường của video nguồn: agent gọi qua REST hay MCP không cần đổi chế độ tài khoản." },
    ],
  },
  {
    version: "2.0.0-beta.27",
    date: "2026-11-03",
    bytes: null,
    sha256: null,
    url: null,
    notes: [
      { en: "The Extend button and the API say why a video cannot be extended before you click.", vi: "Nút Kéo dài và API nói rõ vì sao video không kéo dài được trước khi bạn bấm." },
      { en: "A video conversation now reports its extend steps and its newest video.", vi: "Hội thoại video nay báo các bước kéo dài và video mới nhất." },
    ],
  },
  {
    version: "2.0.0-beta.24",
    date: "2026-11-02",
    bytes: 162840722,
    sha256: "ED1D97D94111017F713D455479BE8A928FCAE7AAE6A8ADD966C981767DD5CE31",
    url: null,
    notes: [
      { en: "New name: Muse4AI (your data and settings stay where they were).", vi: "Tên mới: Muse4AI (dữ liệu và cài đặt của bạn giữ nguyên)." },
      { en: "Installer and app in English and Vietnamese.", vi: "Bộ cài và ứng dụng có tiếng Anh và tiếng Việt." },
    ],
  },
  {
    version: "2.0.0-beta.23",
    date: "2026-11-02",
    bytes: null,
    sha256: null,
    url: null,
    notes: [
      { en: "Queue shows a picture and the prompt for every job, with a quick preview on hover.", vi: "Hàng chờ hiện hình và prompt của từng việc, rê chuột để xem nhanh." },
      { en: "The whole app is available in English and Vietnamese; English is the default.", vi: "Toàn bộ ứng dụng có tiếng Anh và tiếng Việt; mặc định là tiếng Anh." },
      { en: "Faster Queue filtering and smooth scrolling with thousands of jobs.", vi: "Lọc Hàng chờ nhanh hơn, cuộn mượt với hàng nghìn việc." },
    ],
  },
  {
    version: "2.0.0-beta.19",
    date: "2026-11-02",
    bytes: null,
    sha256: null,
    url: null,
    notes: [
      { en: "Answers in Ask are shown as tidy articles (headings, lists, tables).", vi: "Câu trả lời trong Hỏi đáp hiện như bài viết gọn (tiêu đề, danh sách, bảng)." },
      { en: "Muse4AI now works with Muse only; support for another site was removed.", vi: "Muse4AI giờ chỉ làm việc với Muse; đã bỏ hỗ trợ một trang khác." },
    ],
  },
];

export const LATEST_RELEASE: Release = RELEASES[0] as Release;
