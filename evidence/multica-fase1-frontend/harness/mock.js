// Evidence harness only (not part of the repo): seeds window.muse with sample Fase 1 data (work item, keputusan, artefak)
// so the real built renderer from Baxter's patch on f262412 can be screenshotted.
(function () {
  var now = Date.now();
  var min = 60000;
  var members = [
    { employeeId: "em_juno", employeeName: "Juno", employeeHandle: "full-stack-developer-tim-muse", role: "Mandor / Full-stack", avatar: 0 },
    { employeeId: "em_baxter", employeeName: "Baxter", employeeHandle: "frontend-tim-muse", role: "Frontend", avatar: 1 },
    { employeeId: "em_pepper", employeeName: "Pepper", employeeHandle: "backend-tim-muse", role: "Backend", avatar: 2 },
    { employeeId: "em_merlin", employeeName: "Merlin", employeeHandle: "qa-reviewer-tim-muse", role: "QA / Reviewer", avatar: 3 },
    { employeeId: "em_pax", employeeName: "Pax", employeeHandle: "qa-dokumentasi-dan-integrator-tim-muse", role: "QA / Dokumentasi", avatar: 4 }
  ].map(function (m) {
    return Object.assign({ groupId: "g1", description: m.role + " Tim Muse Redy", joinedAt: now - 86400000 }, m);
  });
  var employees = members.map(function (m, i) {
    return {
      id: m.employeeId, name: m.employeeName, handle: m.employeeHandle, description: m.description,
      avatar: m.avatar, accountId: "acc" + i, swapMode: "keep", autoSwap: false, syncedAt: now - 5 * min,
      syncError: null, syncErrorAt: null, skipped: [], createdAt: now - 86400000, updatedAt: now, rev: 1,
      status: i === 1 ? "working" : "idle", accountAlias: m.employeeName, fileCount: 3, totalBytes: 4096,
      currentTask: i === 1 ? { code: "V-0040", title: "P0 UI/UX Grup Chat", state: "running" } : null,
      openTasks: i === 1 ? 1 : 0, runningTasks: i === 1 ? 1 : 0, accountTrouble: null, progress: null, suggestion: null
    };
  });
  var group = {
    id: "g1", name: "Tim Muse Redy", description: "Ruang gotong royong Juno, Baxter, Pepper, Merlin, dan Pax",
    createdAt: now - 86400000, updatedAt: now, rev: 7, memberCount: 5, activeTasks: 2,
    lastMessage: "Lampirkan daftar file berubah/diff beserta bukti visual inspector/tab/drawer.", lastMessageAt: now - 2 * min
  };
  var group2 = {
    id: "g2", name: "Rilis beta.9", description: "Persiapan rilis berikutnya",
    createdAt: now - 2 * 86400000, updatedAt: now - 3600000, rev: 3, memberCount: 3, activeTasks: 0,
    lastMessage: "Menunggu hasil review QA.", lastMessageAt: now - 3600000
  };
  function msg(id, kind, sender, body, agoMin, taskId) {
    return { id: id, groupId: "g1", kind: kind, senderEmployeeId: null, senderName: sender, body: body, groupTaskId: taskId || null, createdAt: now - agoMin * min };
  }
  var detail = {
    group: group,
    members: members,
    messages: [
      msg("m1", "user", "Redy", "@frontend-tim-muse kerjakan P0 UI/UX Grup Chat: timeline dominan, rail grup, inspector bertab/drawer. Kontrak data jangan berubah.", 48),
      msg("m2", "employee", "Baxter", "CLAIM Baxter — Frontend. Saya kerjakan di branch feat/grup-chat-ui-ux, hanya file UI + test UI.", 45, "t1"),
      msg("m3", "employee", "Juno", "Kontrak disetujui. Inspector inline di layar lebar, drawer overlay di bawah 1280px, satu kolom di bawah 900px. Bukti wajib: typecheck, test, build, screenshot tiga ukuran.", 40),
      msg("m4", "employee", "Baxter", "Implementasi ter-push sebagai commit f651f43. Timeline flex-1 maks 880px, daftar grup bisa diciutkan jadi rail 68px, inspector 280px bertab Ringkasan/Tugas/Anggota/Aturan, composer ringkas, auto-scroll kondisional + tombol Pesan baru.", 18, "t1"),
      msg("m5", "employee", "Merlin", "Review dimulai. Tolong lampirkan daftar file berubah/diff implementasi P0 beserta bukti visual inspector/tab/drawer pada tiga ukuran: 1440x900, 1100x800, 760x900.", 2, "t2")
    ],
    tasks: [
      { id: "t1", groupId: "g1", messageId: "m1", employeeId: "em_baxter", employeeName: "Baxter", employeeHandle: "frontend-tim-muse", employeeTaskSeq: 40, employeeTaskCode: "V-0040", title: "P0 UI/UX Grup Chat: timeline dominan, rail, inspector bertab", prompt: "Implementasi P0", status: "review", priority: "tinggi", blocker: "Menunggu verdict QA atas bukti visual tiga ukuran.", followUpOwner: "Merlin", workItemId: "w1", resultText: null, error: null, parentGroupTaskId: null, rootGroupTaskId: "t1", handoffDepth: 0, handoffFromEmployeeId: null, handoffFromName: null, createdAt: now - 45 * min, updatedAt: now - 18 * min, rev: 4 },
      { id: "t2", groupId: "g1", messageId: "m5", employeeId: "em_merlin", employeeName: "Merlin", employeeHandle: "qa-reviewer-tim-muse", employeeTaskSeq: 12, employeeTaskCode: "QA-12", title: "Review bukti P0: diff + screenshot inspector/tab/drawer", prompt: "Review", status: "blocked", priority: "tinggi", blocker: "Kontrak basis branch fase 1 belum dibekukan Juno; implementasi UI menunggu kepastian f262412 vs main.", followUpOwner: "Juno", workItemId: "w1", resultText: null, error: null, parentGroupTaskId: "t1", rootGroupTaskId: "t1", handoffDepth: 1, handoffFromEmployeeId: "em_baxter", handoffFromName: "Baxter", createdAt: now - 15 * min, updatedAt: now - 2 * min, rev: 2 },
      { id: "t3", groupId: "g1", messageId: "m3", employeeId: "em_pepper", employeeName: "Pepper", employeeHandle: "backend-tim-muse", employeeTaskSeq: 9, employeeTaskCode: "BE-09", title: "Cek regresi kontrak group.list/detail/send", prompt: "Cek kontrak", status: "working", priority: "normal", blocker: null, followUpOwner: null, workItemId: "w2", resultText: "Kontrak tidak berubah.", error: null, parentGroupTaskId: null, rootGroupTaskId: "t3", handoffDepth: 0, handoffFromEmployeeId: null, handoffFromName: null, createdAt: now - 39 * min, updatedAt: now - 20 * min, rev: 3 }
    ],
    workItems: [
      { id: "w1", groupId: "g1", title: "Fase 1: work item + inbox keputusan + steer", goal: "Timeline Grup Chat tetap dominan. Papan/detail work item terpilih, tab Keputusan dengan badge/filter/resolusi, composer Koreksi tugas yang mengantre jujur, artefak menargetkan work item terpilih.", priority: "tinggi", status: "blocked", criteria: ["patch", "test", "review", "field"], evidenceKinds: ["patch", "test"], ownerEmployeeId: "em_baxter", ownerName: "Baxter", openDecisionCount: 1, taskCount: 2, doneTasks: 0, createdAt: now - 50 * min, updatedAt: now - 2 * min },
      { id: "w2", groupId: "g1", title: "Backend data run + dedup keputusan", goal: "Pepper: data run, keputusan, dedup, keamanan berdasarkan kontrak Juno.", priority: "normal", status: "running", criteria: ["patch", "test", "review", "field"], evidenceKinds: ["test"], ownerEmployeeId: "em_pepper", ownerName: "Pepper", openDecisionCount: 0, taskCount: 1, doneTasks: 0, createdAt: now - 40 * min, updatedAt: now - 9 * min }
    ],
    artifacts: [
      { id: "a1", groupId: "g1", workItemId: "w1", groupTaskId: "t1", name: "fase1-frontend.patch", kind: "patch", content: "Groups.tsx + groups-ui.test.ts saja; shared/backend/IPC tidak diubah.", createdBy: "Baxter", createdAt: now - 6 * min },
      { id: "a2", groupId: "g1", workItemId: "w1", groupTaskId: "t1", name: "groups-ui 17/17 lulus", kind: "test", content: "npx vitest run test/groups-ui.test.ts test/groups.test.ts -> 32 passed", createdBy: "Baxter", createdAt: now - 5 * min }
    ],
    blockers: [
      { groupTaskId: "t2", workItemId: "w1", employeeName: "Merlin", blocker: "Kontrak basis branch fase 1 belum dibekukan Juno; implementasi UI menunggu kepastian f262412 vs main.", followUpOwner: "Juno", createdAt: now - 12 * min, resolvedAt: null, evidence: null },
      { groupTaskId: "t3", workItemId: "w2", employeeName: "Pepper", blocker: "Nama IPC steer belum ada di kontrak.", followUpOwner: "Juno", createdAt: now - 30 * min, resolvedAt: now - 20 * min, evidence: "UI memakai group.send terikat groupTaskId + penjelasan antre; IPC steer backend menyusul Pepper/Juno." }
    ],
    decisions: [
      { id: "d1", workItemId: "w1", groupTaskId: "t2", kind: "blocked", priority: "tinggi", title: "Keputusan: bekukan kontrak kanonis Fase 1", detail: "Kontrak basis branch fase 1 belum dibekukan Juno; implementasi UI menunggu kepastian f262412.", status: "open", critical: true, createdAt: now - 12 * min, resolvedAt: null, evidence: null }
    ],
    steers: [
      { id: "s1", groupId: "g1", groupTaskId: "t1", workItemId: "w1", text: "Pakai nama IPC kanonis.", status: "queued", clientRequestId: "steer-harness-1", createdAt: now - 4 * min, deliveredAt: null, error: null }
    ],
    summary: {
      active: 1, blocked: 1, review: 1, done: 0, failed: 0, cancelled: 0, handoffs: 1,
      members: members.map(function (m) {
        return { employeeId: m.employeeId, active: m.employeeId === "em_merlin" ? 1 : 0, done: m.employeeId === "em_pepper" ? 1 : 0, failed: 0, total: 1 };
      })
    }
  };
  var snapshot = {
    accounts: [], proxies: [], batches: [], chains: [], recovered: null,
    settings: {
      onboardingStep: 4, riskAccepted: true, libraryDir: "", perAccountConcurrency: 1, globalConcurrency: 4,
      preSubmitRetries: 1, notifications: false, launchAtLogin: false, displayMode: "solid", lastRoute: "/groups/g1",
      closeToTrayExplained: true, apiEnabled: false, apiPort: 0, apiAccess: "local", apiNamedHost: "",
      apiDomainEnabled: false, apiDomainHost: "", apiDomainProxy: "direct", extendMaxSteps: 10,
      bridgeHttpEnabled: false, concurrencyUiPages: 2, language: "en", updateCheck: false
    },
    engine: { connected: true, uiChangedKinds: [], vibesUiChanged: false, diskFreeBytes: null, diskState: "ok", gpuCompositing: false, osTransparency: false, osReducedMotion: true, version: "2.1.1-beta.8" },
    capabilities: {}, counts: { unfinished: 0, review: 0, failedUnseen: 0 },
    employees: employees, groups: [group, group2], rev: 1
  };
  window.muse = {
    platform: "linux",
    pathForFile: function () { return ""; },
    onEvents: function (cb) {
      var t = setInterval(function () { cb([]); }, 2000);
      return function () { clearInterval(t); };
    },
    invoke: function (command) {
      var data = null;
      if (command === "app.snapshot") data = snapshot;
      else if (command === "group.list") data = [group, group2];
      else if (command === "group.detail") data = detail;
      return Promise.resolve({ ok: true, data: data });
    }
  };
  // Drive the UI into the state each screenshot must prove.
  var q = new URLSearchParams(location.search);
  var wantDrawer = q.get("drawer") === "1";
  var wantTab = q.get("tab");
  var wantSteer = q.get("steer") === "1";
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    if (tries > 100) { clearInterval(timer); return; }
    if (wantDrawer) {
      var btn = document.querySelector('button[aria-label="Buka panel grup"]');
      if (btn) { btn.click(); wantDrawer = false; return; }
      if (!document.querySelector("#grup-inspector")) return;
    }
    if (wantTab) {
      var tab = document.getElementById("grup-tab-" + wantTab);
      if (tab) { tab.click(); wantTab = null; }
      return;
    }
    if (wantSteer) {
      var btns = Array.prototype.slice.call(document.querySelectorAll("button"));
      var koreksi = btns.find(function (b) { return b.textContent.trim() === "Koreksi tugas" && b.offsetParent !== null; });
      if (koreksi) { koreksi.click(); wantSteer = false; return; }
      return;
    }
    if (!wantDrawer && !wantTab && !wantSteer && document.querySelector("#grup-inspector")) {
      document.title = "EVIDENCE-READY";
      clearInterval(timer);
    }
  }, 100);
})();
