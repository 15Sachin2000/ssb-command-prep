/* SSB Command Prep — Static Cloud SPA (Vercel-ready, IndexedDB + localStorage isolated) */

const state = {
  tab: "dashboard",
  materials: null,
  ebookMap: {},
  progress: null,
  attempts: [],
  allAttempts: [],
  seenHistory: null,
  filters: { oir: "all", ppdt: "all", tat: "all", wat: "all", srt: "all", piq: "all" },
  checklist: {},
  callup: null,
  callupFiles: [],
  piq: {},
  config: {},
  muted: false,
  activeTimer: null,
  audioCtx: null,
  pendingSubmission: null,
  pendingDraft: null,
  currentInspectAttemptId: null,
  busy: { oir: false, ocr: false, submitting: false, reEval: false, models: false, restoring: false, callup: false },
  revealPPDTPreviews: false,
  revealTATPreviews: false,
  oirSession: null,
  ppdtSession: null,
  tatSession: null,
  watSession: null,
  srtSession: null,
  sdtSession: null,
  gtoSession: null,
};

const OLQ_LABELS = {
  EI: "Effective Intelligence", RA: "Reasoning Ability", OA: "Organising Ability", PE: "Power of Expression",
  SA: "Social Adaptability", CO: "Cooperation", SR: "Sense of Responsibility",
  IN: "Initiative", SC: "Self-Confidence", SD: "Speed of Decision", IG: "Influencing Group", LI: "Liveliness",
  DE: "Determination", CU: "Courage", ST: "Stamina",
};

const TAB_META = {
  dashboard: ["Command Dashboard", "Isolated per-browser progress (IndexedDB + localStorage). Your data & API key stay private in your browser."],
  oir: ["Day 1 • OIR Intelligence Test", "Timed Verbal & Non-Verbal Reasoning sets (350 questions including visual cube & matrix sets)."],
  ppdt: ["Day 1 • Picture Perception & Description Test", "30s picture observation → 1m Box & 1-line Action → 4m paper story → 1m narration → 15m GD."],
  tat: ["Day 2 • Thematic Apperception Test (TAT)", "Authentic 12-slide cycle (11 pictures + blank slide) or custom sprint at 30s + 4m/slide."],
  wat: ["Day 2 • Word Association Test (WAT)", "15-second automatic projector flashes from 17 WAT PPT decks & 567-word bank."],
  srt: ["Day 2 • Situation Reaction Test (SRT)", "60 real-life situations in 30 minutes from SRT-1 to SRT-7 decks."],
  sdt: ["Day 2 • Self-Description Test (SDT)", "15-minute timed introspection across all 5 mandatory assessor perspectives."],
  gto: ["Day 3–4 • GTO (GPE, GD & Lecturette)", "Visual GPE map scenarios, 15m Group Discussion & 3m+3m Lecturette card simulator."],
  piq: ["Day 2–4 • PIQ & Personal Interview Coach", "Save your PIQ dossier in-browser and practice PIQ-aware rapid-fire IO questions."],
  research: ["SSB Research & Doctrine", "5-day test architecture & 15 Officer-Like Qualities (OLQs) assessment criteria."],
  callup: ["Call-Up Letter & Joining Dossier", "Import your SSB call-up letter (PDF / photo / text) with AI to auto-generate orders & checklist."],
};

function playCue(freq = 880, durationMs = 180, type = "sine") {
  if (state.muted) return;
  try {
    if (!state.audioCtx) state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (state.audioCtx.state === "suspended") state.audioCtx.resume();
    const osc = state.audioCtx.createOscillator();
    const gain = state.audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.14, state.audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, state.audioCtx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(state.audioCtx.destination);
    osc.start();
    osc.stop(state.audioCtx.currentTime + durationMs / 1000);
  } catch (_) {}
}

function clearRunningTimer() {
  if (state.activeTimer) {
    clearInterval(state.activeTimer);
    state.activeTimer = null;
  }
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function mediaUrl(p) {
  if (!p) return "";
  if (p.startsWith("/media/")) return p.replace("/media/", "/materials/");
  if (p.startsWith("/materials/")) return p;
  return `/materials/${p.replace(/^\/+/, "")}`;
}

const APP_ASSET_VERSION = "21";

async function fetchJSON(url) {
  const sep = url.includes("?") ? "&" : "?";
  const r = await fetch(`${url}${sep}v=${APP_ASSET_VERSION}`);
  if (!r.ok) throw new Error(`Failed loading ${url} (${r.status})`);
  return r.json();
}

async function init() {
  setupNavigation();
  setupDropzone();
  setupCallupDropzone();
  try {
    const [tat, ppdt, wat, srt, oir, doctrine] = await Promise.all([
      fetchJSON("/materials/tat_manifest.json"),
      fetchJSON("/materials/ppdt_manifest.json"),
      fetchJSON("/materials/wat_decks.json"),
      fetchJSON("/materials/srt_decks.json"),
      fetchJSON("/materials/oir_sets.json"),
      fetchJSON("/materials/ssb_doctrine.json"),
    ]);
    state.materials = { tat, ppdt, wat, srt, oir, doctrine };
    state.ebookMap = Object.fromEntries((wat.ebook_samples || []).map((e) => [String(e.word).toUpperCase(), e.examples_raw]));
    state.config = SSBStorage.loadConfig();
    state.piq = SSBStorage.getPIQ();
    state.checklist = SSBStorage.getChecklist();
    state.callup = SSBStorage.getCallup();
    await refreshProgress();
    const initialTab = (window.location.hash || "").replace(/^#/, "");
    if (initialTab && TAB_META[initialTab]) {
      switchTab(initialTab);
    } else {
      renderCurrentView();
    }
  } catch (err) {
    document.getElementById("viewContainer").innerHTML = `<div class="card"><h3>Failed to load static SSB materials</h3><p class="muted">${esc(err.message)}</p></div>`;
  }
}

async function refreshProgress() {
  state.progress = await SSBStorage.getProgressSummary();
  const all = await SSBStorage.listAttempts(0);
  state.allAttempts = all;
  state.attempts = all.slice(0, 30);
  state.seenHistory = SSBStorage.extractSeenHistory(all, state.materials);
  try {
    state.pendingDraft = await SSBStorage.getDraft();
  } catch (_) {
    state.pendingDraft = null;
  }
  renderDraftBanner();
  updateHeaderStats();
}

function getSeen() {
  if (!state.seenHistory) {
    state.seenHistory = SSBStorage.extractSeenHistory(state.allAttempts || state.attempts || [], state.materials);
  }
  return state.seenHistory;
}

function shuffleItems(arr) {
  const copy = [...(arr || [])];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Picks up to `count` items strictly from unseen items first; falls back to full pool only when 0 unseen remain. */
function pickUnseenPool(items, isSeenFn, count) {
  const unseen = shuffleItems(items.filter((it) => !isSeenFn(it)));
  if (unseen.length > 0) {
    return { selected: unseen.slice(0, count), unseenRemaining: unseen.length, recycled: false };
  }
  return { selected: shuffleItems(items).slice(0, count), unseenRemaining: 0, recycled: true };
}

function setSectionFilter(key, val) {
  state.filters[key] = val;
  renderCurrentView();
}

async function resetSectionUnseen(testTypes, label) {
  const types = Array.isArray(testTypes) ? testTypes : [testTypes];
  if (!confirm(`Reset your "Unseen" pool for ${label || types.join(", ")}? Your evaluated reports and OLQ scores will remain safe in history.`)) return;
  types.forEach((t) => SSBStorage.setUnseenReset(t));
  await refreshProgress();
  renderCurrentView();
}

function renderCoverageBanner({ title, unseen, total, unitLabel, doneLabel = "Done", filterKey = null, counts = null, actionsHtml = "", resetTypes = null }) {
  const safeTotal = Math.max(1, total);
  const done = Math.max(0, total - unseen);
  const pct = Math.min(100, Math.round((done / safeTotal) * 100));
  const curFilter = filterKey ? (state.filters[filterKey] || "all") : "all";
  const filterHtml = filterKey && counts ? `
    <div class="filter-pills">
      <button class="filter-pill ${curFilter === "unseen" ? "active" : ""}" onclick="setSectionFilter('${filterKey}', 'unseen')">Unseen (${counts.unseen})</button>
      <button class="filter-pill ${curFilter === "all" ? "active" : ""}" onclick="setSectionFilter('${filterKey}', 'all')">All (${counts.total})</button>
      <button class="filter-pill ${curFilter === "done" ? "active" : ""}" onclick="setSectionFilter('${filterKey}', 'done')">${doneLabel} (${counts.done})</button>
    </div>` : "";
  const resetBtn = resetTypes && done > 0
    ? `<button class="btn btn-ghost btn-sm" onclick="resetSectionUnseen(${JSON.stringify(resetTypes).replace(/"/g, "&quot;")}, '${esc(title)}')" title="Start a fresh unseen cycle without deleting reports">↺ Reset Pool</button>`
    : "";

  return `
    <div class="coverage-banner">
      <div class="coverage-top">
        <div class="coverage-stats">
          <strong style="font-size:13.5px;">${esc(title)}</strong>
          <span class="badge ${unseen > 0 ? "info" : "good"}">${unseen} / ${total} ${esc(unitLabel)} Unseen</span>
          <span class="badge ${done > 0 ? "good" : ""}">${done} ${esc(doneLabel)} (${pct}%)</span>
          ${unseen === 0 && total > 0 ? `<span class="badge warn">All Completed — Reset Pool for Fresh Cycle</span>` : ""}
        </div>
        <div class="flex-row" style="gap:8px;">
          ${actionsHtml}
          ${resetBtn}
        </div>
      </div>
      <div class="coverage-track"><div class="coverage-fill" style="width:${pct}%"></div></div>
      ${filterHtml}
    </div>`;
}

function renderDraftBanner() {
  const el = document.getElementById("draftBanner");
  if (!el) return;
  const d = state.pendingDraft;
  if (!d) {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }
  const imgCount = (d.uploaded_images || []).length;
  const wc = (d.submitted_text || "").trim() ? d.submitted_text.trim().split(/\s+/).length : 0;
  const when = d.updated_at ? d.updated_at.slice(11, 16) + " UTC" : "recently";
  el.classList.remove("hidden");
  el.innerHTML = `
    <div class="card" style="background:var(--accent-soft);border-color:rgba(212,166,74,0.45);padding:12px 16px;">
      <div class="flex-row" style="justify-content:space-between;">
        <div>
          <span class="badge warn">SAVED / INTERRUPTED DRAFT</span>
          <strong style="margin-left:8px;">${esc(d.test_type)} — ${esc(d.deck_name || d.deck_id)}</strong>
          <span class="muted small" style="margin-left:8px;">${imgCount} sheet photo(s) • ${wc} words • saved ${esc(when)}</span>
        </div>
        <div class="flex-row">
          <button class="btn btn-primary btn-sm" onclick="resumePendingDraft()">▶ Resume &amp; Submit Draft</button>
          <button class="btn btn-ghost btn-sm" onclick="discardPendingDraft()">✕ Discard</button>
        </div>
      </div>
    </div>`;
}

function updateHeaderStats() {
  const m = state.materials;
  if (m) {
    const totalSrt = (m.srt || []).reduce((acc, d) => acc + d.count, 0);
    const totalOir = (m.oir || []).reduce((acc, d) => acc + d.count, 0);
    document.getElementById("matSummary").textContent =
      `${m.tat.length} TAT • ${m.ppdt.length} PPDT • ${m.wat.master_words.length} WAT • ${totalSrt} SRT • ${totalOir} OIR`;
  }
  const p = state.progress;
  document.getElementById("topReadinessScore").textContent =
    p && p.total_attempts > 0 ? `${p.average_score}/10 (${p.total_attempts} runs)` : "No runs yet";

  const badge = document.getElementById("engineBadge");
  const btext = document.getElementById("engineBadgeText");
  if ((state.config?.gemini_api_key || "").trim()) {
    badge.classList.add("gemini");
    btext.textContent = `AI: Your Gemini (${state.config.gemini_model || "gemini-3.8-flash"})`;
  } else {
    badge.classList.remove("gemini");
    btext.textContent = "AI: Tesseract.js + Local Rubric";
  }
}

function setupNavigation() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      clearRunningTimer();
      state.tab = btn.dataset.tab;
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, "", `#${state.tab}`);
      }
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const [title, sub] = TAB_META[state.tab] || ["SSB Prep", ""];
      document.getElementById("pageTitle").textContent = title;
      document.getElementById("pageSubtitle").textContent = sub;
      renderCurrentView();
    });
  });
}

function switchTab(tabId) {
  const btn = document.querySelector(`.nav-item[data-tab="${tabId}"]`);
  if (btn) btn.click();
}

function renderCurrentView() {
  const container = document.getElementById("viewContainer");
  switch (state.tab) {
    case "dashboard": renderDashboard(container); break;
    case "oir": renderOIR(container); break;
    case "ppdt": renderPPDT(container); break;
    case "tat": renderTAT(container); break;
    case "wat": renderWAT(container); break;
    case "srt": renderSRT(container); break;
    case "sdt": renderSDT(container); break;
    case "gto": renderGTO(container); break;
    case "piq": renderPIQ(container); break;
    case "research": renderResearch(container); break;
    case "callup": renderCallup(container); break;
  }
}

// ---------- SVG Charts ----------
function renderOLQRadarSVG(olqMap) {
  const codes = Object.keys(OLQ_LABELS);
  const cx = 185, cy = 175, maxR = 126, n = codes.length;
  const pts = (valFn) => codes.map((c, i) => {
    const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
    const r = valFn(c) * maxR;
    return `${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`;
  }).join(" ");
  let rings = "", axes = "", labels = "";
  [0.25, 0.5, 0.75, 1.0].forEach((f) => { rings += `<polygon points="${pts(() => f)}" fill="none" stroke="#243140" stroke-width="1" />`; });
  codes.forEach((c, i) => {
    const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
    const x2 = cx + maxR * Math.cos(ang), y2 = cy + maxR * Math.sin(ang);
    const lx = cx + (maxR + 22) * Math.cos(ang), ly = cy + (maxR + 22) * Math.sin(ang);
    axes += `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#1e2936" stroke-width="1" />`;
    const val = olqMap?.[c] || 0;
    labels += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" fill="${val > 0 && val < 6 ? "#e06c6c" : "#cbd5e1"}" font-size="10.5" font-weight="700">${c}${val > 0 ? ` (${val})` : ""}</text>`;
  });
  const dataPoly = pts((c) => Math.max(0.05, (olqMap?.[c] || 0) / 10));
  return `<svg viewBox="0 0 370 350" style="width:100%;max-width:390px;display:block;margin:0 auto;">${rings}${axes}<polygon points="${dataPoly}" fill="rgba(212, 166, 74, 0.24)" stroke="#d4a64a" stroke-width="2.2" />${labels}</svg>`;
}

function renderTrendSVG(trend) {
  if (!trend || trend.length === 0) return `<div class="muted" style="padding:36px;text-align:center;">No completed assessments yet. Start a timed drill to plot your progress curve.</div>`;
  const w = 520, h = 190, padL = 34, padR = 16, padT = 18, padB = 28;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const stepX = trend.length > 1 ? plotW / (trend.length - 1) : plotW / 2;
  const points = trend.map((t, idx) => ({
    x: padL + (trend.length === 1 ? plotW / 2 : idx * stepX),
    y: padT + plotH - (Math.min(10, Math.max(0, t.score)) / 10) * plotH,
    ...t,
  }));
  const poly = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  let grid = "";
  [0, 5, 7.5, 10].forEach((v) => {
    const y = padT + plotH - (v / 10) * plotH;
    grid += `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="${v === 7.5 ? "rgba(111,158,107,0.4)" : "#1e2936"}" stroke-dasharray="${v === 7.5 ? "4 3" : ""}" /><text x="6" y="${y + 4}" fill="#6e8197" font-size="10">${v}</text>`;
  });
  const dots = points.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#d4a64a" stroke="#0c1014" stroke-width="1.5"><title>#${p.id} ${p.test_type}: ${p.score}/10 (${p.date})</title></circle><text x="${p.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#8ea0b5" font-size="9">${p.test_type}</text>`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;display:block;">${grid}${points.length > 1 ? `<polyline points="${poly}" fill="none" stroke="#d4a64a" stroke-width="2.4" />` : ""}${dots}</svg>`;
}

// ---------- 1. DASHBOARD ----------
function renderDashboard(el) {
  const p = state.progress;
  const j = p?.readiness_judgment || {};
  const factorEntries = Object.entries(p?.factor_averages || {});

  el.innerHTML = `
    <div class="stack">
      <div class="grid-4">
        <div class="kpi-card"><div class="kpi-label">Completed Drills</div><div class="kpi-val">${p.total_attempts}</div><div class="kpi-sub">${p.total_practice_minutes} mins timed practice</div></div>
        <div class="kpi-card"><div class="kpi-label">Mean Assessor Score</div><div class="kpi-val" style="color:var(--accent)">${p.average_score}<span class="muted" style="font-size:14px">/10</span></div><div class="kpi-sub">Target ≥ 7.5 for safe recommendation</div></div>
        <div class="kpi-card"><div class="kpi-label">Speed Completion</div><div class="kpi-val">${p.completion_rate}%</div><div class="kpi-sub">Items finished within SSB clock</div></div>
        <div class="kpi-card"><div class="kpi-label">Verdict Trajectory</div><div class="kpi-val" style="font-size:15px;line-height:1.3;margin-top:8px;">${esc(j.status)}</div><div class="kpi-sub">${esc(j.recommended_next_drill)}</div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Board Readiness Judgment &amp; Quick Launch</h3>
          <div class="flex-row">
            <button class="btn btn-primary btn-sm" onclick="copyReportForChat(null, this)">📋 Copy Progress Brief for Chat</button>
            <button class="btn btn-ghost btn-sm" onclick="downloadMarkdownReport(null)">⬇ Download .md</button>
            <button class="btn btn-ghost btn-sm" onclick="switchTab('ppdt')">▶ PPDT</button>
            <button class="btn btn-ghost btn-sm" onclick="switchTab('tat')">▶ TAT</button>
            <button class="btn btn-ghost btn-sm" onclick="switchTab('wat')">▶ WAT (15s)</button>
            <button class="btn btn-ghost btn-sm" onclick="switchTab('srt')">▶ SRT (60)</button>
          </div>
        </div>
        <p style="margin:0;color:#d6e0eb;">${esc(j.summary)}</p>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">15 Officer-Like Qualities (OLQ) Profile</h3><span class="badge info">4 Factors • DIPR Scale</span></div>
          ${renderOLQRadarSVG(p.olq_averages)}
          <div style="margin-top:10px;">
            ${factorEntries.map(([fn, fv]) => `
              <div class="bar-row"><div class="bar-label" title="${esc(fn)}">${esc(fn)}</div><div class="bar-track"><div class="bar-fill" style="width:${(fv / 10) * 100}%"></div></div><div class="bar-val">${fv || "—"}</div></div>
            `).join("")}
          </div>
        </div>

        <div class="stack">
          <div class="card"><div class="card-header"><h3 class="card-title">Performance Trajectory</h3><span class="badge good">7.5+ Target Line</span></div>${renderTrendSVG(p.trend)}</div>
          <div class="card">
            <div class="card-header"><h3 class="card-title">Priority Improvement Areas</h3></div>
            ${p.weakest_olqs?.length ? `
              <div class="grid-2">
                <div><div class="field-label" style="color:var(--danger)">Focus OLQs</div>${p.weakest_olqs.map((o) => `<div class="flex-row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border)"><span><strong>${o.code}</strong> — ${esc(OLQ_LABELS[o.code])}</span><span class="badge ${o.score < 6 ? "bad" : "warn"}">${o.score}/10</span></div>`).join("")}</div>
                <div><div class="field-label" style="color:var(--olive)">Strongest OLQs</div>${p.strongest_olqs.map((o) => `<div class="flex-row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border)"><span><strong>${o.code}</strong> — ${esc(OLQ_LABELS[o.code])}</span><span class="badge good">${o.score}/10</span></div>`).join("")}</div>
              </div>
            ` : `<p class="muted" style="margin:0;">Complete drills to unlock per-OLQ gap analysis.</p>`}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Module-by-Module Breakdown</h3></div>
        ${Object.keys(p.by_test_type || {}).length ? `
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Test</th><th>Attempts</th><th>Avg Score</th><th>Best</th><th>Latest</th><th>Avg Speed Completion</th></tr></thead><tbody>
          ${Object.entries(p.by_test_type).map(([tt, d]) => `<tr><td><strong>${tt}</strong></td><td>${d.count}</td><td>${d.avg_score}/10</td><td>${d.best_score}/10</td><td>${d.latest_score}/10</td><td>${d.avg_completion_pct}%</td></tr>`).join("")}
          </tbody></table></div>
        ` : `<p class="muted" style="margin:0;">No tests recorded yet.</p>`}
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Recent Evaluated Submissions (Saved in Your Browser's IndexedDB)</h3></div>
        ${state.pendingDraft ? `
          <div class="oir-q-card" style="border-color:rgba(212,166,74,0.45);background:var(--accent-soft);margin-bottom:14px;">
            <div class="flex-row" style="justify-content:space-between;">
              <div>
                <span class="badge warn">PENDING DRAFT</span>
                <strong style="margin-left:8px;">${esc(state.pendingDraft.test_type)} — ${esc(state.pendingDraft.deck_name || state.pendingDraft.deck_id)}</strong>
                <div class="muted small" style="margin-top:4px;">${(state.pendingDraft.uploaded_images || []).length} sheet photo(s) staged • ${(state.pendingDraft.submitted_text || "").trim().split(/\s+/).filter(Boolean).length} words • Last saved ${esc((state.pendingDraft.updated_at || "").slice(0, 16).replace("T", " "))}</div>
              </div>
              <div class="flex-row">
                <button class="btn btn-primary btn-sm" onclick="resumePendingDraft()">▶ Resume &amp; Evaluate</button>
                <button class="btn btn-ghost btn-sm" onclick="discardPendingDraft()">Discard</button>
              </div>
            </div>
          </div>` : ""}
        ${state.attempts.length ? `
          <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>Date</th><th>Test</th><th>Deck / Set</th><th>Completion</th><th>Score</th><th>Engine</th><th>Verdict</th><th></th></tr></thead><tbody>
          ${state.attempts.map((a) => `
            <tr>
              <td>${a.id}</td><td class="muted">${(a.created_at || "").slice(0, 16).replace("T", " ")}</td>
              <td><span class="badge info">${esc(a.test_type)}</span></td><td>${esc(a.deck_name || a.deck_id || "Custom")}</td>
              <td>${a.attempted_items}/${a.total_items}</td><td><strong>${a.overall_score}/10</strong></td>
              <td class="muted small">${esc(a.evaluator_engine)}</td>
              <td><span class="badge ${a.overall_score >= 7.5 ? "good" : a.overall_score >= 6 ? "warn" : "bad"}">${esc(a.verdict)}</span></td>
              <td><button class="btn btn-ghost btn-sm" onclick="inspectAttempt(${a.id})">View Report</button></td>
            </tr>`).join("")}
          </tbody></table></div>
        ` : `<p class="muted" style="margin:0;">Your submitted paper sheets and AI evaluation reports will appear here.</p>`}
      </div>
    </div>
  `;
}

// ---------- 2. OIR ----------
function getOIRTopicLabel(setObj) {
  const id = String(setObj?.id || "").toLowerCase();
  if (id.includes("cube")) return "Visual Cubes (3D)";
  if (id.includes("nonverbal_visual")) return "Non-Verbal Mirror, Dice & Matrix";
  if (id.includes("verbal_logic")) return "Blood Relations, Directions & Syllogisms";
  if (id.includes("quant_clock")) return "Clocks, Calendars & Ratios";
  if (id.includes("numerical_ability")) return "Numerical Ability";
  if (id.includes("coding")) return "Coding & Decoding";
  if (id.includes("series_completion")) return "Series Completion";
  if (id.includes("rearrange_words")) return "Jumbled Words & Sentences";
  if (id.includes("proverb")) return "Proverbs & Idioms";
  if (id.includes("last_alphabet") || id.includes("last_digit")) return "Last Alphabet & Digit";
  if (id.includes("word_order")) return "Word Order";
  if (id.includes("absurd_statements")) return "Absurd Statements & Logic";
  return "Mixed OIR Aptitude";
}

function getAllUniqueOIRQuestions(sets) {
  const uniq = new Map();
  for (const s of (sets || [])) {
    const topic = getOIRTopicLabel(s);
    for (const q of (s.questions || [])) {
      const k = SSBStorage.oirQuestionKey(q);
      if (k && !uniq.has(k)) uniq.set(k, { ...q, _topic: topic });
    }
  }
  return [...uniq.values()];
}

function formatOIRPromptHTML(q) {
  const raw = String(q?.prompt || "");
  if (!/unscramble/i.test(raw) || !q?.solution) return esc(raw);
  const targetSorted = String(q.solution).trim().toLowerCase().split("").sort().join("");
  const sepIdx = raw.toLowerCase().indexOf("below.");
  const prefix = sepIdx >= 0 ? raw.slice(0, sepIdx + 6) : "";
  const tail = sepIdx >= 0 ? raw.slice(sepIdx + 6) : raw;
  let underlined = false;
  const formattedTail = tail.split(/([A-Za-z]+)/).map((part) => {
    if (!underlined && /^[A-Za-z]+$/.test(part) && part.toLowerCase().split("").sort().join("") === targetSorted) {
      underlined = true;
      return `<u class="oir-underline">${esc(part)}</u>`;
    }
    return esc(part);
  }).join("");
  return esc(prefix) + formattedTail;
}

function renderOIR(el) {
  const sets = state.materials?.oir || [];
  const seen = getSeen();
  if (!state.oirSession) {
    const allUniqueQs = getAllUniqueOIRQuestions(sets);
    const unseenUniqueQs = allUniqueQs.filter((q) => !seen.oirQuestions.has(SSBStorage.oirQuestionKey(q)));
    const topicCount = new Set(allUniqueQs.map((q) => q._topic)).size;
    const enriched = sets.map((s) => {
      const qs = s.questions || [];
      const unseenInSet = qs.filter((q) => !seen.oirQuestions.has(SSBStorage.oirQuestionKey(q))).length;
      const best = seen.oirDeckBest.get(s.id);
      const isDone = best !== undefined || unseenInSet === 0;
      return { s, unseenInSet, best, isDone };
    });
    const unseenBookletCount = enriched.filter((x) => !x.isDone).length;
    const filterVal = state.filters.oir || "all";
    const visibleSets = enriched.filter((x) => filterVal === "all" || (filterVal === "unseen" ? !x.isDone : x.isDone));

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">Officer Intelligence Rating (OIR) — Mock &amp; Topic Bank</h3><p class="muted small" style="margin:2px 0 0;">${sets.length} topic sets across ${topicCount} OIR topics (${allUniqueQs.length} unique questions) — run full timed all-topic SSB mocks or drill individual topics.</p></div>
        </div>
        ${renderCoverageBanner({
          title: "OIR Question Bank Coverage",
          unseen: unseenUniqueQs.length,
          total: allUniqueQs.length,
          unitLabel: "Questions",
          doneLabel: "Solved",
          filterKey: "oir",
          counts: { total: sets.length, unseen: unseenBookletCount, done: sets.length - unseenBookletCount },
          resetTypes: "OIR",
          actionsHtml: `
            <button class="btn btn-primary btn-sm" onclick="startRandomUnseenOIRMix(15)">⚡ Quick ${Math.min(15, unseenUniqueQs.length || 15)} Unseen Qs</button>
            <button class="btn btn-ghost btn-sm" onclick="startRandomUnseenOIRBooklet()">🎲 Random Unseen Topic</button>
          `,
        })}
        <div class="field-label">Authentic All-Topics SSB Mock Tests (Covers Every Topic + Real Countdown):</div>
        <div class="grid-3" style="margin-bottom:16px;">
          <div class="card" style="background:linear-gradient(180deg, rgba(30,43,58,0.85), rgba(16,23,32,0.95));border-color:rgba(212,166,74,0.4);">
            <div class="flex-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;"><div style="font-weight:700;">Real SSB OIR Mock (40 Qs)</div><span class="badge warn" style="flex-shrink:0;">17:00</span></div>
            <p class="muted small">Authentic Stage-I pace (~25.5s/Q). Balanced across all ${topicCount} OIR topics (unseen first).</p>
            <button class="btn btn-primary btn-sm" onclick="startFullMockOIR(40, 17)">▶ Start 40 Qs • 17 Min Mock</button>
          </div>
          <div class="card" style="background:var(--bg-elev);">
            <div class="flex-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;"><div style="font-weight:700;">Full 50-Question OIR Mock</div><span class="badge info" style="flex-shrink:0;">22:00</span></div>
            <p class="muted small">Extended 50 Q booklet covering all ${topicCount} topics (~26s/Q, unseen prioritized).</p>
            <button class="btn btn-ghost btn-sm" onclick="startFullMockOIR(50, 22)">▶ Start 50 Qs • 22 Min Mock</button>
          </div>
          <div class="card" style="background:var(--bg-elev);">
            <div class="flex-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;"><div style="font-weight:700;">All-Topics Express (20 Qs)</div><span class="badge info" style="flex-shrink:0;">08:30</span></div>
            <p class="muted small">Fast warm-up drawing 1–2 questions from every single OIR topic (~25.5s/Q).</p>
            <button class="btn btn-ghost btn-sm" onclick="startFullMockOIR(20, 8.5)">⚡ Start 20 Qs • 8.5 Min</button>
          </div>
        </div>
        <div class="field-label">Or Drill by Topic Booklet (${visibleSets.length} shown):</div>
        <div class="grid-3">
          ${visibleSets.length ? visibleSets.map(({ s, unseenInSet, best, isDone }) => {
            const pctDone = s.count ? Math.round(((s.count - unseenInSet) / s.count) * 100) : 0;
            return `<div class="card" style="background:var(--bg-elev);">
              <div class="flex-row" style="justify-content:space-between;margin-bottom:4px;">
                <strong style="font-size:14px;">${esc(s.name)}</strong>
                <span class="badge ${isDone ? "good" : "info"}">${best !== undefined ? `Done • ${best}/10` : isDone ? "Completed" : "Unseen"}</span>
              </div>
              <div class="muted small">${unseenInSet}/${s.count} unseen • ${s.recommended_minutes} min target</div>
              <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${pctDone}%"></div></div>
              <div class="flex-row">
                <button class="btn btn-primary btn-sm" onclick="startOIR('${esc(s.id)}')">Start Timed Test</button>
                ${unseenInSet > 0 && unseenInSet < s.count ? `<button class="btn btn-ghost btn-sm" onclick="startOIR('${esc(s.id)}', true)">Unseen Only (${unseenInSet})</button>` : ""}
                <button class="btn btn-ghost btn-sm" onclick="copyOIRSetQuestions('${esc(s.id)}', this)" title="Copy all questions in this set">📋 Copy</button>
              </div>
            </div>`;
          }).join("") : `<div class="muted small">No OIR booklets match this filter.</div>`}
        </div>
      </div>`;
    return;
  }
  const sess = state.oirSession;
  el.innerHTML = `
    <div class="arena">
      <div class="arena-hud">
        <div><span class="badge info">OIR TEST</span><strong style="margin-left:8px;font-size:16px;">${esc(sess.set.name)}</strong><div class="muted small">Attempted: <span id="oirAttemptCount">0</span>/${sess.set.questions.length} • No negative marking</div></div>
        <div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('OIR', this)">📋 Copy Questions</button><div class="timer-box" id="oirTimer">${fmtTime(sess.remaining)}</div><button class="btn btn-primary" id="btnSubmitOIR" onclick="submitOIR()">Submit &amp; Grade OIR</button><button class="btn btn-ghost btn-sm" id="btnCancelOIR" onclick="cancelOIR()">Exit</button></div>
      </div>
      <div>
        ${sess.set.questions.map((q) => {
          const optsEntries = Object.entries(q.options || {});
          const isNumeric = /digit/i.test(q.prompt || "");
          return `
          <div class="oir-q-card">
            <div class="flex-row" style="justify-content:space-between;align-items:flex-start;margin-bottom:6px;">
              <div style="font-weight:600;flex:1;">Q${q.num}. ${formatOIRPromptHTML(q)}</div>
              ${q._topic ? `<span class="badge" style="flex-shrink:0;font-size:10.5px;">${esc(q._topic)}</span>` : ""}
            </div>
            ${q.image ? `<img src="${esc(mediaUrl(q.image))}" style="max-width:100%;max-height:360px;border-radius:8px;background:#fff;padding:6px;margin:8px 0;display:block;" />` : ""}
            ${q.svg ? `<div>${q.svg}</div>` : ""}
            ${optsEntries.length ? `
              <div class="oir-opts">${optsEntries.map(([k, v]) => `<button class="oir-opt ${sess.answers[q.num] === k ? "selected" : ""}" onclick="pickOIROption(${q.num}, '${k}', this)"><strong>${k.toUpperCase()}.</strong> ${esc(v)}</button>`).join("")}</div>
            ` : `
              <div class="oir-blank-wrap">
                <label class="muted small" for="oirBlank_${q.num}">${isNumeric ? "Type single digit (0–9):" : "Type single letter (a–z):"}</label>
                <input type="text" id="oirBlank_${q.num}" class="input oir-blank-input" maxlength="8"
                  inputmode="${isNumeric ? "numeric" : "text"}" autocapitalize="none" autocomplete="off" spellcheck="false"
                  placeholder="${isNumeric ? "e.g. 4" : "e.g. a"}"
                  value="${esc(sess.answers[q.num] || "")}"
                  oninput="pickOIRBlank(${q.num}, this.value)" />
              </div>
            `}
          </div>`;
        }).join("")}
      </div>
    </div>`;
}

function startOIR(setId, unseenOnly = false) {
  const s = (state.materials?.oir || []).find((x) => x.id === setId);
  if (!s) return;
  let setToRun = s;
  if (unseenOnly) {
    const seen = getSeen();
    const filtered = (s.questions || []).filter((q) => !seen.oirQuestions.has(SSBStorage.oirQuestionKey(q)));
    if (filtered.length) {
      const renumbered = filtered.map((q, idx) => ({ ...q, num: idx + 1 }));
      setToRun = { ...s, id: `${s.id}_unseen`, name: `${s.name} (Unseen ${renumbered.length})`, questions: renumbered, count: renumbered.length, recommended_minutes: Math.max(3, Math.ceil(renumbered.length * 0.5)) };
    }
  }
  launchOIRSession(setToRun);
}

function startRandomUnseenOIRBooklet() {
  const sets = state.materials?.oir || [];
  if (!sets.length) return;
  const seen = getSeen();
  const { selected } = pickUnseenPool(sets, (s) => seen.oirDeckBest.has(s.id), 1);
  if (selected[0]) launchOIRSession(selected[0]);
}

function startRandomUnseenOIRMix(count = 15) {
  const sets = state.materials?.oir || [];
  const allUnique = getAllUniqueOIRQuestions(sets);
  if (!allUnique.length) return;
  const seen = getSeen();
  const { selected } = pickUnseenPool(allUnique, (q) => seen.oirQuestions.has(SSBStorage.oirQuestionKey(q)), count);
  const renumbered = selected.map((q, idx) => ({ ...q, num: idx + 1 }));
  launchOIRSession({
    id: `oir_unseen_mix_${renumbered.length}`,
    name: `Quick ${renumbered.length} Unseen OIR Sprint`,
    count: renumbered.length,
    plannedSeconds: Math.round(renumbered.length * 30),
    questions: renumbered,
  });
}

/** Builds a balanced, all-topics SSB OIR mock test prioritizing unseen questions in each topic bucket. */
function startFullMockOIR(targetCount = 40, exactMinutes = 17) {
  const sets = state.materials?.oir || [];
  const allUnique = getAllUniqueOIRQuestions(sets);
  if (!allUnique.length) return;

  const seenSet = getSeen().oirQuestions;
  const bucketsMap = new Map();
  for (const q of allUnique) {
    if (!bucketsMap.has(q._topic)) bucketsMap.set(q._topic, []);
    bucketsMap.get(q._topic).push(q);
  }

  // Order each topic bucket with shuffled unseen questions first, followed by shuffled seen questions
  const topicQueues = shuffleItems([...bucketsMap.values()]).map((items) => {
    const unseen = shuffleItems(items.filter((q) => !seenSet.has(SSBStorage.oirQuestionKey(q))));
    const seen = shuffleItems(items.filter((q) => seenSet.has(SSBStorage.oirQuestionKey(q))));
    return [...unseen, ...seen];
  });

  // Round-robin pass 1: draw unseen questions evenly across every topic
  const picked = [];
  const pickedKeys = new Set();
  const tryTakeUnseenFirst = (onlyUnseen) => {
    let added = true;
    while (picked.length < targetCount && added) {
      added = false;
      for (const queue of topicQueues) {
        if (picked.length >= targetCount) break;
        const idx = queue.findIndex((q) => {
          const k = SSBStorage.oirQuestionKey(q);
          if (pickedKeys.has(k)) return false;
          return onlyUnseen ? !seenSet.has(k) : true;
        });
        if (idx !== -1) {
          const [q] = queue.splice(idx, 1);
          pickedKeys.add(SSBStorage.oirQuestionKey(q));
          picked.push(q);
          added = true;
        }
      }
    }
  };

  tryTakeUnseenFirst(true);
  if (picked.length < targetCount) tryTakeUnseenFirst(false);

  const mixed = shuffleItems(picked).map((q, idx) => ({ ...q, num: idx + 1 }));
  const topicTotal = new Set(mixed.map((q) => q._topic)).size;
  launchOIRSession({
    id: `oir_full_mock_${mixed.length}`,
    name: `SSB All-Topics OIR Mock (${mixed.length} Qs • ${topicTotal} Topics)`,
    count: mixed.length,
    plannedSeconds: Math.round(exactMinutes * 60),
    questions: mixed,
  });
}

function launchOIRSession(s) {
  clearRunningTimer();
  const planned = s.plannedSeconds || (s.recommended_minutes || 10) * 60;
  state.oirSession = { set: s, answers: {}, planned, remaining: planned, startedAt: Date.now() };
  playCue(880, 180);
  renderCurrentView();
  state.activeTimer = setInterval(() => {
    if (!state.oirSession) return clearRunningTimer();
    state.oirSession.remaining -= 1;
    const tEl = document.getElementById("oirTimer");
    if (tEl) { tEl.textContent = fmtTime(state.oirSession.remaining); tEl.classList.toggle("urgent", state.oirSession.remaining <= 60); }
    if (state.oirSession.remaining <= 0) { playCue(660, 400); submitOIR(); }
  }, 1000);
}
function pickOIROption(qNum, optKey, btn) {
  if (!state.oirSession) return;
  state.oirSession.answers[qNum] = optKey;
  btn.parentElement.querySelectorAll(".oir-opt").forEach((b) => b.classList.remove("selected"));
  btn.classList.add("selected");
  const cEl = document.getElementById("oirAttemptCount");
  if (cEl) cEl.textContent = Object.keys(state.oirSession.answers).length;
}
function pickOIRBlank(qNum, val) {
  if (!state.oirSession) return;
  const clean = String(val || "").trim();
  if (clean) state.oirSession.answers[qNum] = clean;
  else delete state.oirSession.answers[qNum];
  const cEl = document.getElementById("oirAttemptCount");
  if (cEl) cEl.textContent = Object.keys(state.oirSession.answers).length;
}
function cancelOIR() { clearRunningTimer(); state.oirSession = null; renderCurrentView(); }
async function submitOIR() {
  if (!state.oirSession || state.busy.oir) return;
  state.busy.oir = true;
  clearRunningTimer();
  const btnSub = document.getElementById("btnSubmitOIR");
  const btnCan = document.getElementById("btnCancelOIR");
  if (btnSub) { btnSub.disabled = true; btnSub.textContent = "Grading OIR..."; }
  if (btnCan) btnCan.disabled = true;
  try {
    const sess = state.oirSession;
    const actual = Math.max(1, Math.round((Date.now() - sess.startedAt) / 1000));
    const ev = await SSBEvaluator.evaluateSubmission({
      test_type: "OIR", prompt_payload: { questions: sess.set.questions },
      answers_map: sess.answers, planned_sec: sess.planned, actual_sec: actual,
    });
    const saved = await SSBStorage.saveAttempt({
      test_type: "OIR", deck_id: sess.set.id, deck_name: sess.set.name, mode: "interactive",
      duration_planned_sec: sess.planned, duration_actual_sec: actual,
      total_items: sess.set.questions.length, attempted_items: ev.attempted_items,
      prompt_payload: { questions: sess.set.questions }, submitted_text: JSON.stringify(sess.answers),
      ocr_text: "", ocr_confidence: 0, uploaded_images: [],
      evaluator_engine: ev.evaluator_engine, overall_score: ev.overall_score,
      verdict: ev.verdict, olq_scores: ev.olq_scores, evaluation: ev,
    });
    state.oirSession = null;
    await refreshProgress();
    renderCurrentView();
    openEvalModal(saved);
  } finally {
    state.busy.oir = false;
  }
}

// ---------- 3. PPDT ----------
const PPDT_PHASES = {
  view: { duration: 30, next: "box", cue: [920, 220], hudLabel: "Phase 1/3 • OBSERVE (30s)", badgeClass: "warn", badgeText: "PHASE 1 / 3 • OBSERVE PICTURE (30s)", skipLabel: "Skip to Box (1m) →" },
  box: { duration: 60, next: "write", cue: [820, 220], hudLabel: "Phase 2/3 • BOX &amp; ACTION (1m)", badgeClass: "good", badgeText: "PHASE 2 / 3 • MARK BOX &amp; 1-LINE ACTION (1:00)", skipLabel: "Skip to Story (4m) →" },
  write: { duration: 240, next: null, cue: [740, 280], hudLabel: "Phase 3/3 • WRITE STORY (4m)", badgeClass: "info", badgeText: "PHASE 3 / 3 • WRITE STORY ON PAPER (4:00)", skipLabel: "" },
};
const PPDT_TOTAL_DURATION = Object.values(PPDT_PHASES).reduce((sum, p) => sum + p.duration, 0);
function renderPPDT(el) {
  const pics = state.materials?.ppdt || [];
  const doneSet = getSeen().ppdtIds;
  const unseenCount = pics.filter((p) => !doneSet.has(Number(p.id))).length;
  const filterVal = state.filters.ppdt || "all";
  const visiblePics = pics.filter((p) => {
    const isDone = doneSet.has(Number(p.id));
    return filterVal === "all" || (filterVal === "unseen" ? !isDone : isDone);
  });
  if (!state.ppdtSession) {
    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">PPDT Real-Time Screening Simulator</h3><p class="muted small" style="margin:2px 0 0;">Pictures stay <strong>sealed until the 30s timer starts</strong>, followed by <strong>1m Box &amp; Action</strong> and <strong>4m Story writing</strong> — just like real SSB Day 1.</p></div>
          <div class="flex-row">
            <label class="flex-row small"><input type="checkbox" id="ppdtHazeToggle" checked /> Simulate SSB Haze</label>
            <label class="flex-row small"><input type="checkbox" ${state.revealPPDTPreviews ? "checked" : ""} onchange="state.revealPPDTPreviews = this.checked; renderCurrentView();" /> 👀 Reveal Previews</label>
          </div>
        </div>
        ${renderCoverageBanner({
          title: "PPDT Sealed Card Coverage",
          unseen: unseenCount,
          total: pics.length,
          unitLabel: "Cards",
          doneLabel: "Practiced",
          filterKey: "ppdt",
          counts: { total: pics.length, unseen: unseenCount, done: pics.length - unseenCount },
          resetTypes: "PPDT",
          actionsHtml: `<button class="btn btn-primary btn-sm" onclick="startRandomPPDT()">🎲 Random Unseen PPDT</button>`,
        })}
        <div class="grid-3">${visiblePics.length ? visiblePics.map((p) => {
          const isDone = doneSet.has(Number(p.id));
          return `<div class="card" style="background:var(--bg-elev);">
            ${state.revealPPDTPreviews
              ? `<img src="${mediaUrl(`ppdt/${p.filename}`)}" style="width:100%;height:150px;object-fit:cover;border-radius:8px;background:#fff;" />`
              : `<div style="height:120px;border-radius:8px;background:#0a0e13;border:1px dashed #2e3b4c;display:grid;place-items:center;text-align:center;padding:10px;">
                   <div><div style="font-size:22px;">🔒</div><div class="muted small">Sealed Picture #${p.id}</div></div>
                 </div>`}
            <div class="flex-row" style="justify-content:space-between;margin:10px 0 8px;">
              <strong>PPDT Card #${p.id}</strong>
              <span class="badge ${isDone ? "good" : "info"}">${isDone ? "Practiced" : "Unseen"}</span>
            </div>
            ${state.revealPPDTPreviews ? `<div class="muted small" style="margin-bottom:8px;">${esc(p.title)}</div>` : ""}
            <button class="btn btn-primary btn-sm" onclick="startPPDT(${p.id})">Launch 30s + 1m + 4m Drill</button>
          </div>`;
        }).join("") : `<div class="muted small">No PPDT cards match this filter.</div>`}</div>
      </div>`;
    return;
  }
  const s = state.ppdtSession;
  const phaseCfg = PPDT_PHASES[s.phase] || PPDT_PHASES.write;
  const stageBody = s.phase === "view"
    ? `<img src="${mediaUrl(`ppdt/${s.pic.filename}`)}" class="projector-img ${s.hazy ? "hazy" : ""}" /><p class="muted small" style="margin:10px 0 0;">Observe carefully — do not write yet. Note character count, age, sex, mood &amp; main action.</p>`
    : s.phase === "box"
      ? `<h2>Picture Hidden — Fill Top Box &amp; 1-Line Action Only</h2><p class="muted" style="max-width:580px;">Mark every perceived character in the corner box (<strong>Age, Sex M/F, Mood +/0/-</strong>, circle your <strong>Hero</strong>) and write the <strong>1-line Action</strong> below it. Wait for the 4-minute cue to start the story body.</p><div style="margin-top:8px;max-width:520px;text-align:left;background:#0d131a;border:1px solid #263241;border-radius:10px;padding:12px 16px;"><div class="small" style="font-weight:700;color:#9ad195;margin-bottom:4px;">On Your A4 Sheet (1 Minute):</div><div class="muted small">1. Draw Box &rarr; mark Age / Sex (M/F) / Mood (+, 0, &minus;) &amp; circle Hero<br />2. Write crisp 1-line Action (who does what)<br />3. Stop &amp; align before the 4m Story phase begins</div></div>`
      : `<h2>Write Your Complete Story on A4 Paper</h2><p class="muted" style="max-width:580px;">Write 11–14 lines (~100–120 words) consistent with your Box &amp; 1-line Action: <strong>Past</strong> (situation origin) &rarr; <strong>Present Action</strong> (how the Hero resolves it) &rarr; <strong>Positive Outcome</strong>.</p>`;
  const stageHTML = `<div class="badge ${phaseCfg.badgeClass}" style="margin-bottom:12px;">${phaseCfg.badgeText}</div>${stageBody}`;
  const skipBtn = phaseCfg.skipLabel ? `<button class="btn btn-ghost btn-sm" onclick="advancePPDTPhase()">${phaseCfg.skipLabel}</button>` : "";
  el.innerHTML = `
    <div class="arena">
      <div class="arena-hud"><div><span class="badge warn">PPDT #${s.pic.id}</span> <span class="badge ${phaseCfg.badgeClass}" style="margin-left:6px;">${phaseCfg.hudLabel}</span></div>
      <div class="flex-row"><div class="timer-box" id="ppdtTimer">${fmtTime(s.remaining)}</div>${skipBtn}<button class="btn btn-success" onclick="finishPPDTAndSubmit()">Finish &amp; Submit Paper →</button><button class="btn btn-ghost btn-sm" onclick="cancelPPDT()">Cancel</button></div></div>
      <div class="projector-stage">${stageHTML}</div>
    </div>`;
}
function startRandomPPDT() {
  const pics = state.materials?.ppdt || [];
  if (!pics.length) return;
  const seen = getSeen().ppdtIds;
  const { selected } = pickUnseenPool(pics, (p) => seen.has(Number(p.id)), 1);
  if (selected[0]) startPPDT(selected[0].id);
}
function startPPDT(picId) {
  const pic = (state.materials?.ppdt || []).find((x) => x.id === picId);
  if (!pic) return;
  const hazy = document.getElementById("ppdtHazeToggle")?.checked ?? true;
  clearRunningTimer();
  const initial = PPDT_PHASES.view;
  state.ppdtSession = { pic, hazy, phase: "view", remaining: initial.duration, planned: PPDT_TOTAL_DURATION, startedAt: Date.now() };
  playCue(initial.cue[0], initial.cue[1]);
  renderCurrentView();
  state.activeTimer = setInterval(() => {
    const s = state.ppdtSession;
    if (!s) return clearRunningTimer();
    s.remaining -= 1;
    const tEl = document.getElementById("ppdtTimer");
    if (tEl) { tEl.textContent = fmtTime(s.remaining); tEl.classList.toggle("urgent", s.remaining <= 10); }
    if (s.remaining <= 0) advancePPDTPhase();
  }, 1000);
}
function advancePPDTPhase() {
  const s = state.ppdtSession; if (!s) return;
  const nextKey = PPDT_PHASES[s.phase]?.next;
  if (nextKey) {
    const cfg = PPDT_PHASES[nextKey];
    s.phase = nextKey;
    s.remaining = cfg.duration;
    playCue(cfg.cue[0], cfg.cue[1]);
    renderCurrentView();
  } else {
    playCue(580, 420);
    finishPPDTAndSubmit();
  }
}
function cancelPPDT() { clearRunningTimer(); state.ppdtSession = null; renderCurrentView(); }
function finishPPDTAndSubmit() {
  if (!state.ppdtSession) return;
  clearRunningTimer();
  const s = state.ppdtSession;
  const actual = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
  state.ppdtSession = null; renderCurrentView();
  openSubmitModal({
    test_type: "PPDT", deck_id: `ppdt_${s.pic.id}`, deck_name: `PPDT Picture #${s.pic.id}`,
    duration_planned_sec: s.planned, duration_actual_sec: actual, total_items: 1,
    prompt_payload: { title: s.pic.title, image_path: `ppdt/${s.pic.filename}` },
    hint: "Upload a photo of your handwritten PPDT sheet (Box + Action + Story) or type below.",
  });
}

// ---------- 4. TAT ----------
function renderTAT(el) {
  const pics = state.materials?.tat || [];
  const seenIds = getSeen().tatIds;
  const unseenCount = pics.filter((p) => !seenIds.has(Number(p.id))).length;
  const filterVal = state.filters.tat || "all";
  const visiblePics = pics.filter((p) => {
    const isSeen = seenIds.has(Number(p.id));
    return filterVal === "all" || (filterVal === "unseen" ? !isSeen : isSeen);
  });
  if (!state.tatSession) {
    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">TAT Simulator (${pics.length} Sealed Pictures)</h3><p class="muted small" style="margin:2px 0 0;">All slides stay <strong>hidden until the 30s timer starts</strong> — draws strictly unseen pictures first.</p></div>
          <label class="flex-row small"><input type="checkbox" ${state.revealTATPreviews ? "checked" : ""} onchange="state.revealTATPreviews = this.checked; renderCurrentView();" /> 👀 Reveal Previews (Review Mode)</label>
        </div>
        ${renderCoverageBanner({
          title: "TAT Picture Bank Coverage",
          unseen: unseenCount,
          total: pics.length,
          unitLabel: "Pictures",
          doneLabel: "Done",
          filterKey: "tat",
          counts: { total: pics.length, unseen: unseenCount, done: pics.length - unseenCount },
          resetTypes: "TAT",
        })}
        <div class="grid-3" style="margin-bottom:16px;">
          <div class="card" style="background:var(--bg-elev);"><div class="flex-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;"><div style="font-weight:700;">Full SSB 12 Unseen</div><span class="badge info" style="flex-shrink:0;">48m</span></div><p class="muted small">11 unseen pictures + 12th Blank Slide.</p><button class="btn btn-primary btn-sm" onclick="startTAT(12, true)">Start 12 Unseen Slides</button></div>
          <div class="card" style="background:var(--bg-elev);"><div class="flex-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;"><div style="font-weight:700;">Half Battery (6 Unseen)</div><span class="badge info" style="flex-shrink:0;">27m</span></div><p class="muted small">${unseenCount >= 5 ? "5 unseen pictures + 1 Blank Slide (no repeats)." : `Uses ${unseenCount} remaining unseen + Blank.`}</p><button class="btn btn-primary btn-sm" onclick="startTAT(6, true)">Start 6 Unseen Slides</button></div>
          <div class="card" style="background:var(--bg-elev);"><div class="flex-row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;"><div style="font-weight:700;">Single Unseen Sprint</div><span class="badge info" style="flex-shrink:0;">4.5m</span></div><p class="muted small">1 random unseen picture from remaining ${unseenCount}.</p><button class="btn btn-ghost btn-sm" onclick="startTAT(1, false)">🎲 Random Unseen Picture</button></div>
        </div>
        <div class="field-label">Or pick a Sealed TAT Card (${visiblePics.length} shown):</div>
        <div class="grid-4" style="max-height:420px;overflow-y:auto;">${visiblePics.length ? visiblePics.map((p) => {
          const isSeen = seenIds.has(Number(p.id));
          return `<div class="card" style="padding:10px;background:var(--bg-elev);">
            ${state.revealTATPreviews
              ? `<img src="${mediaUrl(`tat/${p.filename}`)}" style="width:100%;height:105px;object-fit:cover;border-radius:6px;background:#fff;" loading="lazy" />`
              : `<div style="height:68px;border-radius:6px;background:#0a0e13;border:1px dashed #2e3b4c;display:grid;place-items:center;"><span class="muted small">🔒 Hidden Until Start</span></div>`}
            <div class="flex-row" style="justify-content:space-between;margin-top:8px;">
              <div><strong class="small">TAT #${p.id}</strong> <span class="badge ${isSeen ? "good" : "info"}" style="font-size:10px;">${isSeen ? "Done" : "Unseen"}</span></div>
              <button class="btn btn-primary btn-sm" onclick="startTATSingle(${p.id})">Start</button>
            </div>
          </div>`;
        }).join("") : `<div class="muted small">No TAT cards match this filter.</div>`}</div>
      </div>`;
    return;
  }
  const s = state.tatSession, cur = s.slides[s.idx];
  el.innerHTML = `
    <div class="arena">
      <div class="arena-hud"><div><span class="badge info">TAT SLIDE ${s.idx + 1} / ${s.slides.length}</span><strong style="margin-left:8px;">${s.phase === "view" ? "OBSERVE PICTURE" : "WRITE STORY ON PAPER"}</strong></div>
      <div class="flex-row"><div class="timer-box" id="tatTimer">${fmtTime(s.remaining)}</div><button class="btn btn-ghost btn-sm" onclick="advanceTATPhase()">Next Phase / Slide →</button><button class="btn btn-success" onclick="finishTATAndSubmit()">Finish &amp; Submit Paper →</button><button class="btn btn-ghost btn-sm" onclick="cancelTAT()">Exit</button></div></div>
      <div class="projector-stage">${s.phase === "view" ? (cur.blank ? `<div style="border:2px dashed #475569;padding:60px 90px;border-radius:12px;"><h2>12th BLANK SLIDE</h2><p class="muted">Craft an inspiring realistic story.</p></div>` : `<img src="${mediaUrl(`tat/${cur.filename}`)}" class="projector-img" />`) : `<div class="badge warn" style="margin-bottom:10px;">SLIDE ${s.idx + 1} — WRITE ON PAPER NOW</div><h2>Story #${s.idx + 1} in Progress</h2><p class="muted">Named Hero + Past Trigger → Concrete Actions → Positive Outcome (~100–130 words).</p>`}</div>
    </div>`;
}
function startTAT(count, includeBlank) {
  const all = state.materials?.tat || [];
  const seen = getSeen().tatIds;
  const targetPics = includeBlank ? count - 1 : count;
  const { selected } = pickUnseenPool(all, (p) => seen.has(Number(p.id)), targetPics);
  const slides = selected.map((p) => ({ ...p, blank: false }));
  if (includeBlank) slides.push({ id: "BLANK", filename: "", blank: true });
  beginTATSession(slides, count === 12 ? "Full 12-Slide Unseen TAT" : `TAT ${slides.length}-Slide Unseen Drill`);
}
function startTATSingle(picId) {
  const pic = (state.materials?.tat || []).find((p) => p.id === picId);
  if (pic) beginTATSession([{ ...pic, blank: false }], `TAT Picture #${picId}`);
}
function beginTATSession(slides, name) {
  clearRunningTimer();
  state.tatSession = { name, slides, idx: 0, phase: slides[0].blank ? "write" : "view", remaining: slides[0].blank ? 240 : 30, planned: slides.length * 270, startedAt: Date.now() };
  playCue(900, 200); renderCurrentView();
  state.activeTimer = setInterval(() => {
    const s = state.tatSession; if (!s) return clearRunningTimer();
    s.remaining -= 1;
    const tEl = document.getElementById("tatTimer");
    if (tEl) { tEl.textContent = fmtTime(s.remaining); tEl.classList.toggle("urgent", s.remaining <= 10); }
    if (s.remaining <= 0) advanceTATPhase();
  }, 1000);
}
function advanceTATPhase() {
  const s = state.tatSession; if (!s) return;
  if (s.phase === "view") { s.phase = "write"; s.remaining = 240; playCue(720, 220); renderCurrentView(); }
  else if (s.idx + 1 < s.slides.length) {
    s.idx += 1; const cur = s.slides[s.idx];
    s.phase = cur.blank ? "write" : "view"; s.remaining = cur.blank ? 240 : 30;
    playCue(960, 250); renderCurrentView();
  } else { playCue(580, 420); finishTATAndSubmit(); }
}
function cancelTAT() { clearRunningTimer(); state.tatSession = null; renderCurrentView(); }
function finishTATAndSubmit() {
  if (!state.tatSession) return;
  clearRunningTimer();
  const s = state.tatSession;
  const actual = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
  const slideImages = s.slides.filter((x) => !x.blank && x.filename).map((x) => `tat/${x.filename}`);
  state.tatSession = null; renderCurrentView();
  openSubmitModal({
    test_type: "TAT", deck_id: `tat_${s.slides.length}`, deck_name: s.name,
    duration_planned_sec: s.planned, duration_actual_sec: actual, total_items: s.slides.length,
    prompt_payload: { slide_count: s.slides.length, slides: s.slides.map((x) => (x.blank ? "BLANK" : `TAT #${x.id}`)), slide_images: slideImages, image_path: slideImages[0] || "" },
    hint: s.slides.length > 1 ? `Upload photo(s) of all ${s.slides.length} handwritten stories.` : "Upload photo of your handwritten TAT story or type below.",
  });
}

// ---------- 5. WAT ----------
function renderWAT(el) {
  const decks = state.materials?.wat?.decks || [];
  const masterWords = state.materials?.wat?.master_words || [];
  const seenWords = getSeen().watWords;
  const uniqueMaster = [...new Map(masterWords.map((w) => [SSBStorage.normWordKey(w), w])).values()];
  const unseenMaster = uniqueMaster.filter((w) => !seenWords.has(SSBStorage.normWordKey(w)));

  if (!state.watSession) {
    const deckMeta = decks.map((d) => {
      const unseenInDeck = (d.words || []).filter((w) => !seenWords.has(SSBStorage.normWordKey(w)));
      return { d, unseenInDeck, isDone: unseenInDeck.length === 0 };
    });
    const unseenDecks = deckMeta.filter((x) => !x.isDone).length;
    const filterVal = state.filters.wat || "all";
    const visibleDecks = deckMeta.filter((x) => filterVal === "all" || (filterVal === "unseen" ? !x.isDone : x.isDone));

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">WAT Projector Simulator (15s / Word)</h3><p class="muted small" style="margin:2px 0 0;">${decks.length} PPT decks • ${uniqueMaster.length} unique words — short drills draw strictly unanswered words first.</p></div>
        </div>
        ${renderCoverageBanner({
          title: "WAT Unanswered Word Bank",
          unseen: unseenMaster.length,
          total: uniqueMaster.length,
          unitLabel: "Words",
          doneLabel: "Answered",
          filterKey: "wat",
          counts: { total: decks.length, unseen: unseenDecks, done: decks.length - unseenDecks },
          resetTypes: "WAT",
        })}
        <div class="grid-3" style="margin-bottom:16px;">
          <div class="card" style="background:var(--bg-elev);">
            <div class="flex-row" style="justify-content:space-between;"><div style="font-weight:700;">Quick 15 Unanswered</div><span class="badge info">${((Math.min(15, unseenMaster.length || 15) * 15) / 60).toFixed(1)}m</span></div>
            <p class="muted small">Picks ${Math.min(15, unseenMaster.length || 15)} fresh unanswered words (no repeats).</p>
            <button class="btn btn-primary btn-sm" onclick="startRandomWAT(15)">⚡ Start Quick 15 Unanswered</button>
          </div>
          <div class="card" style="background:var(--bg-elev);">
            <div class="flex-row" style="justify-content:space-between;"><div style="font-weight:700;">Quick 30 Unanswered</div><span class="badge info">${((Math.min(30, unseenMaster.length || 30) * 15) / 60).toFixed(1)}m</span></div>
            <p class="muted small">Half-battery of ${Math.min(30, unseenMaster.length || 30)} unanswered words.</p>
            <button class="btn btn-ghost btn-sm" onclick="startRandomWAT(30)">🎯 Start 30 Unanswered</button>
          </div>
          <div class="card" style="background:var(--bg-elev);">
            <div class="flex-row" style="justify-content:space-between;"><div style="font-weight:700;">Full 60 Unanswered</div><span class="badge info">${((Math.min(60, unseenMaster.length || 60) * 15) / 60).toFixed(1)}m</span></div>
            <p class="muted small">Full SSB 15-min cycle from remaining ${unseenMaster.length} unanswered.</p>
            <button class="btn btn-ghost btn-sm" onclick="startRandomWAT(60)">📋 Start 60 Unanswered</button>
          </div>
        </div>
        <div class="field-label">Or run a PPT Deck (${visibleDecks.length} shown):</div>
        <div class="grid-4">${visibleDecks.length ? visibleDecks.map(({ d, unseenInDeck, isDone }) => {
          const pctDone = d.count ? Math.round(((d.count - unseenInDeck.length) / d.count) * 100) : 0;
          return `<div class="card" style="background:var(--bg-elev);padding:13px;">
            <div class="flex-row" style="justify-content:space-between;margin-bottom:4px;">
              <strong style="font-size:13.5px;">${esc(d.name)}</strong>
              <span class="badge ${isDone ? "good" : "info"}">${isDone ? "All Done" : `${unseenInDeck.length}/${d.count} left`}</span>
            </div>
            <div class="muted small">${d.count} words • ${(d.count * 15 / 60).toFixed(1)} min</div>
            <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${pctDone}%"></div></div>
            <div class="flex-row">
              ${unseenInDeck.length > 0 && unseenInDeck.length < d.count
                ? `<button class="btn btn-primary btn-sm" onclick="startDeckWAT('${esc(d.id)}', true)">Unseen (${unseenInDeck.length})</button>
                   <button class="btn btn-ghost btn-sm" onclick="startDeckWAT('${esc(d.id)}', false)">Full</button>`
                : `<button class="btn btn-primary btn-sm" onclick="startDeckWAT('${esc(d.id)}', false)">Run 15s Projector</button>`}
              <button class="btn btn-ghost btn-sm" onclick="copyWATDeckWords('${esc(d.id)}', this)" title="Copy word list">📋 Copy</button>
            </div>
          </div>`;
        }).join("") : `<div class="muted small">No WAT decks match this filter.</div>`}</div>
      </div>`;
    return;
  }
  const s = state.watSession;
  el.innerHTML = `
    <div class="arena">
      <div class="arena-hud"><div><span class="badge warn">WORD ${s.idx + 1} / ${s.words.length}</span><strong style="margin-left:8px;">${esc(s.name)}</strong></div>
      <div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('WAT', this)">📋 Copy Words</button><div class="timer-box" id="watWordTimer">${s.wordRemaining}s</div><button class="btn btn-ghost btn-sm" onclick="nextWATWord()">Next →</button><button class="btn btn-success" onclick="finishWATAndSubmit()">Finish &amp; Submit Paper →</button><button class="btn btn-ghost btn-sm" onclick="cancelWAT()">Exit</button></div></div>
      <div class="projector-stage"><div class="muted small" style="margin-bottom:14px;">SLIDE #${s.idx + 1}</div><div class="wat-word-flash">${esc(s.words[s.idx])}</div><div style="width:280px;height:6px;background:#1a222d;border-radius:99px;margin-top:26px;overflow:hidden;"><div id="watProgressBar" style="height:100%;background:var(--accent);width:${(s.wordRemaining / 15) * 100}%;transition:width 0.3s linear;"></div></div></div>
    </div>`;
}
function startDeckWAT(deckId, unseenOnly = false) {
  const d = (state.materials?.wat?.decks || []).find((x) => x.id === deckId);
  if (!d) return;
  let words = d.words || [];
  let label = d.name;
  let id = d.id;
  if (unseenOnly) {
    const seen = getSeen().watWords;
    const filtered = words.filter((w) => !seen.has(SSBStorage.normWordKey(w)));
    if (filtered.length) {
      words = filtered;
      label = `${d.name} (${filtered.length} Unseen)`;
      id = `${d.id}_unseen`;
    }
  }
  beginWATSession(words, id, label);
}
function startRandomWAT(n) {
  const master = state.materials?.wat?.master_words || [];
  const uniqueMaster = [...new Map(master.map((w) => [SSBStorage.normWordKey(w), w])).values()];
  const seen = getSeen().watWords;
  const { selected, recycled } = pickUnseenPool(uniqueMaster, (w) => seen.has(SSBStorage.normWordKey(w)), n);
  const label = recycled ? `Random ${selected.length}-Word Mix (Recycled)` : `Unanswered ${selected.length}-Word Sprint`;
  beginWATSession(selected, `wat_unseen_${selected.length}`, label);
}
function beginWATSession(words, id, name) {
  clearRunningTimer();
  state.watSession = { id, name, words, idx: 0, wordRemaining: 15, planned: words.length * 15, startedAt: Date.now() };
  playCue(1000, 140); renderCurrentView();
  state.activeTimer = setInterval(() => {
    const s = state.watSession; if (!s) return clearRunningTimer();
    s.wordRemaining -= 1;
    const tEl = document.getElementById("watWordTimer"), bEl = document.getElementById("watProgressBar");
    if (tEl) tEl.textContent = `${s.wordRemaining}s`;
    if (bEl) bEl.style.width = `${Math.max(0, (s.wordRemaining / 15) * 100)}%`;
    if (s.wordRemaining <= 0) nextWATWord();
  }, 1000);
}
function nextWATWord() {
  const s = state.watSession; if (!s) return;
  if (s.idx + 1 < s.words.length) { s.idx += 1; s.wordRemaining = 15; playCue(980, 120); renderCurrentView(); }
  else { playCue(580, 420); finishWATAndSubmit(); }
}
function cancelWAT() { clearRunningTimer(); state.watSession = null; renderCurrentView(); }
function finishWATAndSubmit() {
  if (!state.watSession) return;
  clearRunningTimer();
  const s = state.watSession;
  const actual = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
  state.watSession = null; renderCurrentView();
  openSubmitModal({
    test_type: "WAT", deck_id: s.id, deck_name: s.name,
    duration_planned_sec: s.planned, duration_actual_sec: actual, total_items: s.words.length,
    prompt_payload: { words: s.words }, hint: `Upload photo(s) of your numbered WAT sheet (1..${s.words.length}) or paste numbered sentences.`,
  });
}

// ---------- 6. SRT ----------
function renderSRT(el) {
  const decks = state.materials?.srt || [];
  const seenSRT = getSeen().srtTexts;
  const allSits = decks.flatMap((d) => d.situations || []);
  const totalUniqueSRT = new Map(allSits.map((s) => [SSBStorage.normTextKey(s.text), s])).size;
  const unseenAll = [...new Map(allSits.map((s) => [SSBStorage.normTextKey(s.text), s])).values()]
    .filter((s) => !seenSRT.has(SSBStorage.normTextKey(s.text)));

  if (!state.srtSession) {
    const deckMeta = decks.map((d) => {
      const unseenInDeck = (d.situations || []).filter((s) => !seenSRT.has(SSBStorage.normTextKey(s.text)));
      return { d, unseenInDeck, isDone: unseenInDeck.length === 0 };
    });
    const unseenDecks = deckMeta.filter((x) => !x.isDone).length;
    const filterVal = state.filters.srt || "all";
    const visibleDecks = deckMeta.filter((x) => filterVal === "all" || (filterVal === "unseen" ? !x.isDone : x.isDone));

    el.innerHTML = `<div class="card">
      <div class="card-header">
        <div><h3 class="card-title">SRT Booklet Simulator (${totalUniqueSRT} Situations)</h3><p class="muted small" style="margin:2px 0 0;">60 situations in 30 minutes (~30s/situation) — Quick 20 &amp; random mixes prioritize unanswered questions.</p></div>
      </div>
      ${renderCoverageBanner({
        title: "SRT Unsolved Situation Bank",
        unseen: unseenAll.length,
        total: totalUniqueSRT,
        unitLabel: "Situations",
        doneLabel: "Solved",
        filterKey: "srt",
        counts: { total: decks.length, unseen: unseenDecks, done: decks.length - unseenDecks },
        resetTypes: "SRT",
      })}
      <div class="grid-3" style="margin-bottom:16px;">
        <div class="card" style="background:var(--bg-elev);">
          <div class="flex-row" style="justify-content:space-between;"><div style="font-weight:700;">Quick 20 Unanswered</div><span class="badge info">${Math.round(Math.min(20, unseenAll.length || 20) * 0.5)}m</span></div>
          <p class="muted small">20 fresh unsolved situations drawn randomly across all ${decks.length} booklets.</p>
          <button class="btn btn-primary btn-sm" onclick="startRandomUnseenSRT(20)">⚡ Start Quick 20 Unanswered</button>
        </div>
        <div class="card" style="background:var(--bg-elev);">
          <div class="flex-row" style="justify-content:space-between;"><div style="font-weight:700;">Half Set (30 Unanswered)</div><span class="badge info">${Math.round(Math.min(30, unseenAll.length || 30) * 0.5)}m</span></div>
          <p class="muted small">30 unsolved situations from remaining ${unseenAll.length}.</p>
          <button class="btn btn-ghost btn-sm" onclick="startRandomUnseenSRT(30)">🎯 Start 30 Unanswered</button>
        </div>
        <div class="card" style="background:var(--bg-elev);">
          <div class="flex-row" style="justify-content:space-between;"><div style="font-weight:700;">Full 60 Unanswered</div><span class="badge info">${Math.round(Math.min(60, unseenAll.length || 60) * 0.5)}m</span></div>
          <p class="muted small">Full 60-situation SSB battery with zero previously solved repeats.</p>
          <button class="btn btn-ghost btn-sm" onclick="startRandomUnseenSRT(60)">📋 Start 60 Unanswered</button>
        </div>
      </div>
      <div class="field-label">Or pick an SRT Booklet (${visibleDecks.length} shown):</div>
      <div class="grid-3">${visibleDecks.length ? visibleDecks.map(({ d, unseenInDeck, isDone }) => {
        const pctDone = d.count ? Math.round(((d.count - unseenInDeck.length) / d.count) * 100) : 0;
        const quickCount = unseenInDeck.length ? Math.min(20, unseenInDeck.length) : 20;
        return `<div class="card" style="background:var(--bg-elev);">
          <div class="flex-row" style="justify-content:space-between;margin-bottom:4px;">
            <strong style="font-size:15px;">${esc(d.name)}</strong>
            <span class="badge ${isDone ? "good" : "info"}">${isDone ? "All Solved" : `${unseenInDeck.length}/${d.count} Unseen`}</span>
          </div>
          <div class="muted small">${d.count} Situations</div>
          <div class="mini-progress-track"><div class="mini-progress-fill" style="width:${pctDone}%"></div></div>
          <div class="flex-row">
            <button class="btn btn-primary btn-sm" onclick="startSRT('${esc(d.id)}', 20, true)">Quick ${quickCount} Unseen</button>
            <button class="btn btn-ghost btn-sm" onclick="startSRT('${esc(d.id)}', ${unseenInDeck.length > 0 ? unseenInDeck.length : 60}, ${unseenInDeck.length > 0})">${unseenInDeck.length > 0 && unseenInDeck.length < d.count ? `All Unseen (${unseenInDeck.length})` : `Full (${Math.min(60, d.count)} Qs)`}</button>
            <button class="btn btn-ghost btn-sm" onclick="copySRTDeckQuestions('${esc(d.id)}', this)" title="Copy all situations in booklet">📋 Copy</button>
          </div>
        </div>`;
      }).join("") : `<div class="muted small">No SRT booklets match this filter.</div>`}</div>
    </div>`;
    return;
  }
  const s = state.srtSession;
  el.innerHTML = `
    <div class="arena">
      <div class="arena-hud"><div><span class="badge info">SRT BOOKLET</span> <strong style="margin-left:8px;">${esc(s.name)}</strong></div>
      <div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('SRT', this)">📋 Copy Questions</button><button class="btn btn-ghost btn-sm" onclick="toggleSRTView()">${s.bookletView ? "Focus Card" : "Full Booklet"}</button><div class="timer-box" id="srtTimer">${fmtTime(s.remaining)}</div><button class="btn btn-success" onclick="finishSRTAndSubmit()">Finish &amp; Submit Paper →</button><button class="btn btn-ghost btn-sm" onclick="cancelSRT()">Exit</button></div></div>
      ${s.bookletView ? `<div style="max-height:480px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">${s.situations.map((sit, i) => `<div class="oir-q-card" style="margin:0;"><strong>${i + 1}.</strong> ${esc(sit.text)}</div>`).join("")}</div>`
      : `<div class="projector-stage"><div class="badge warn" style="margin-bottom:14px;">SITUATION ${s.idx + 1} / ${s.situations.length}</div><div class="srt-card">${esc(s.situations[s.idx].text)}</div><div class="flex-row" style="margin-top:26px;"><button class="btn btn-ghost" onclick="stepSRT(-1)" ${s.idx === 0 ? "disabled" : ""}>← Prev</button><button class="btn btn-primary" onclick="stepSRT(1)" ${s.idx + 1 >= s.situations.length ? "disabled" : ""}>Next →</button></div></div>`}
    </div>`;
}
function startSRT(deckId, limit, unseenOnly = true) {
  const deck = (state.materials?.srt || []).find((d) => d.id === deckId); if (!deck) return;
  const seen = getSeen().srtTexts;
  let sits;
  if (unseenOnly) {
    const unseen = (deck.situations || []).filter((s) => !seen.has(SSBStorage.normTextKey(s.text)));
    sits = (unseen.length ? shuffleItems(unseen) : (deck.situations || [])).slice(0, limit);
  } else {
    sits = (deck.situations || []).slice(0, limit);
  }
  launchSRTSession(deck.id, `${deck.name} (${sits.length}${unseenOnly ? " Unseen" : ""})`, sits);
}
function startRandomUnseenSRT(limit = 20) {
  const decks = state.materials?.srt || [];
  const allSits = [...new Map(decks.flatMap((d) => d.situations || []).map((s) => [SSBStorage.normTextKey(s.text), s])).values()];
  if (!allSits.length) return;
  const seen = getSeen().srtTexts;
  const { selected, recycled } = pickUnseenPool(allSits, (s) => seen.has(SSBStorage.normTextKey(s.text)), limit);
  const label = recycled ? `Random ${selected.length} SRT Mix (Recycled)` : `Unanswered ${selected.length} SRT Sprint`;
  launchSRTSession(`srt_unseen_${selected.length}`, label, selected);
}
function launchSRTSession(id, name, sits) {
  clearRunningTimer();
  const planned = sits.length * 30;
  state.srtSession = { id, name, situations: sits, idx: 0, bookletView: true, planned, remaining: planned, startedAt: Date.now() };
  playCue(880, 200); renderCurrentView();
  state.activeTimer = setInterval(() => {
    const s = state.srtSession; if (!s) return clearRunningTimer();
    s.remaining -= 1;
    const tEl = document.getElementById("srtTimer");
    if (tEl) { tEl.textContent = fmtTime(s.remaining); tEl.classList.toggle("urgent", s.remaining <= 120); }
    if (s.remaining <= 0) { playCue(580, 420); finishSRTAndSubmit(); }
  }, 1000);
}
function toggleSRTView() { if (state.srtSession) { state.srtSession.bookletView = !state.srtSession.bookletView; renderCurrentView(); } }
function stepSRT(d) { if (state.srtSession) { state.srtSession.idx = Math.max(0, Math.min(state.srtSession.situations.length - 1, state.srtSession.idx + d)); renderCurrentView(); } }
function cancelSRT() { clearRunningTimer(); state.srtSession = null; renderCurrentView(); }
function finishSRTAndSubmit() {
  if (!state.srtSession) return;
  clearRunningTimer();
  const s = state.srtSession, actual = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
  state.srtSession = null; renderCurrentView();
  openSubmitModal({
    test_type: "SRT", deck_id: s.id, deck_name: s.name,
    duration_planned_sec: s.planned, duration_actual_sec: actual, total_items: s.situations.length,
    prompt_payload: { situations: s.situations }, hint: `Upload photo(s) of your numbered SRT reactions (1..${s.situations.length}).`,
  });
}

// ---------- 7. SDT ----------
function renderSDT(el) {
  const sdtAtts = getSeen().sdtAttempts || [];
  const bestSDT = sdtAtts.length ? Math.max(...sdtAtts.map((x) => x.score)) : 0;
  if (!state.sdtSession) {
    el.innerHTML = `<div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Self-Description Test (SDT) — 15 Minutes</h3>
          <p class="muted small" style="margin:2px 0 0;">Write 5 honest paragraphs covering all perspectives.</p>
        </div>
        <div class="flex-row">
          <span class="badge ${sdtAtts.length ? "good" : "info"}">${sdtAtts.length ? `${sdtAtts.length} Completed • Best: ${bestSDT}/10` : "Not Yet Attempted"}</span>
          <button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('SDT', this)">📋 Copy 5 Prompts</button>
          <button class="btn btn-primary" onclick="startSDT()">▶ Start 15:00 SDT Timer</button>
        </div>
      </div>
      <div class="grid-3"><div class="card" style="background:var(--bg-elev);"><strong>1. Parents</strong><p class="muted small">Expectations &amp; family role.</p></div><div class="card" style="background:var(--bg-elev);"><strong>2. Teachers / Bosses</strong><p class="muted small">Work ethic &amp; teamwork.</p></div><div class="card" style="background:var(--bg-elev);"><strong>3. Friends</strong><p class="muted small">Reliability &amp; social traits.</p></div><div class="card" style="background:var(--bg-elev);"><strong>4. Self Opinion</strong><p class="muted small">Strengths + workable weaknesses.</p></div><div class="card" style="background:var(--bg-elev);"><strong>5. Goals to Improve</strong><p class="muted small">Active self-development.</p></div></div>
    </div>`;
    return;
  }
  const s = state.sdtSession;
  el.innerHTML = `<div class="arena"><div class="arena-hud"><div><span class="badge info">SDT IN PROGRESS</span></div><div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('SDT', this)">📋 Copy Prompts</button><div class="timer-box" id="sdtTimer">${fmtTime(s.remaining)}</div><button class="btn btn-success" onclick="finishSDTAndSubmit()">Finish &amp; Submit Paper →</button><button class="btn btn-ghost btn-sm" onclick="cancelSDT()">Exit</button></div></div><div class="projector-stage" style="align-items:flex-start;text-align:left;"><ol style="font-size:16px;line-height:2;color:#e2e8f0;max-width:760px;margin:0 auto;"><li><strong>Parents' Opinion</strong></li><li><strong>Teachers' / Superiors' Opinion</strong></li><li><strong>Friends' Opinion</strong></li><li><strong>Self Opinion (Strengths &amp; Weaknesses)</strong></li><li><strong>Qualities to Improve</strong></li></ol></div></div>`;
}
function startSDT() {
  clearRunningTimer(); state.sdtSession = { remaining: 900, planned: 900, startedAt: Date.now() };
  playCue(880, 200); renderCurrentView();
  state.activeTimer = setInterval(() => {
    const s = state.sdtSession; if (!s) return clearRunningTimer();
    s.remaining -= 1; const tEl = document.getElementById("sdtTimer");
    if (tEl) tEl.textContent = fmtTime(s.remaining);
    if (s.remaining <= 0) { playCue(580, 400); finishSDTAndSubmit(); }
  }, 1000);
}
function cancelSDT() { clearRunningTimer(); state.sdtSession = null; renderCurrentView(); }
function finishSDTAndSubmit() {
  if (!state.sdtSession) return;
  clearRunningTimer();
  const s = state.sdtSession, actual = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
  state.sdtSession = null; renderCurrentView();
  openSubmitModal({ test_type: "SDT", deck_id: "sdt_standard", deck_name: "Self-Description Test", duration_planned_sec: 900, duration_actual_sec: actual, total_items: 5, prompt_payload: { perspectives: ["Parents", "Teachers/Superiors", "Friends", "Self", "Improvement"] }, hint: "Upload photo(s) of your 5-paragraph SDT sheet or paste text." });
}

// ---------- 8. GTO ----------
function renderGTO(el) {
  const doc = state.materials?.doctrine || {};
  const gpes = doc.gpe_scenarios || [], lectCats = doc.lecturette_topics || [], gdTopics = doc.gd_topics || [];
  const seen = getSeen();
  const isGPEDone = (g) => seen.gpeIds.has(String(g.id)) || seen.gpeIds.has(SSBStorage.normTextKey(g.title));
  const isGDDone = (g) => seen.gdTopics.has(SSBStorage.normTextKey(g.topic));
  const allLectTopics = lectCats.flatMap((c) => c.topics || []);
  const unseenGPECount = gpes.filter((g) => !isGPEDone(g)).length;
  const unseenGDCount = gdTopics.filter((g) => !isGDDone(g)).length;
  const unseenLectCount = allLectTopics.filter((t) => !seen.lecturetteTopics.has(SSBStorage.normTextKey(t))).length;

  if (!state.gtoSession) {
    const totalGTO = gpes.length + gdTopics.length + allLectTopics.length;
    const unseenGTO = unseenGPECount + unseenGDCount + unseenLectCount;
    el.innerHTML = `
      ${renderCoverageBanner({
        title: `GTO Unseen Bank (GPE ${unseenGPECount}/${gpes.length} • GD ${unseenGDCount}/${gdTopics.length} • Lect ${unseenLectCount}/${allLectTopics.length})`,
        unseen: unseenGTO,
        total: totalGTO,
        unitLabel: "Prompts",
        doneLabel: "Practiced",
        resetTypes: ["GPE", "GD", "LECTURETTE"],
        actionsHtml: `
          <button class="btn btn-primary btn-sm" onclick="startRandomUnseenGPE()">🎲 Random Unseen GPE</button>
          <button class="btn btn-ghost btn-sm" onclick="drawLecturetteCard()">🎲 Unseen Lecturette</button>
          <button class="btn btn-ghost btn-sm" onclick="startRandomUnseenGD()">🎲 Random Unseen GD</button>
        `,
      })}
      <div class="grid-2">
        <div class="card"><div class="card-header"><h3 class="card-title">Group Planning Exercise (GPE — Visual Maps)</h3><span class="badge info">5m Read + 10m Write</span></div><div class="stack">${gpes.map((g) => {
          const done = isGPEDone(g);
          return `<div class="card" style="background:var(--bg-elev);"><div class="flex-row" style="justify-content:space-between;margin-bottom:6px;"><strong>${esc(g.title)}</strong><span class="badge ${done ? "good" : "info"}">${done ? "Practiced" : "Unseen"}</span></div>${g.map_svg ? `<div style="margin-bottom:8px;">${g.map_svg}</div>` : ""}<p class="muted small" style="margin:0 0 10px;">${esc(g.brief.slice(0, 150))}...</p><div class="flex-row"><button class="btn btn-primary btn-sm" onclick="startGPE('${esc(g.id)}')">Start GPE Simulation</button><button class="btn btn-ghost btn-sm" onclick="copyGPEBrief('${esc(g.id)}', this)">📋 Copy Brief</button></div></div>`;
        }).join("")}</div></div>
        <div class="stack">
          <div class="card"><div class="card-header"><h3 class="card-title">Lecturette Card Draw</h3><span class="badge warn">${unseenLectCount}/${allLectTopics.length} Unseen • 3m+3m</span></div><p class="muted small">Draws unseen topics first across all 4 difficulty categories (prep 3 min, speak 3 min).</p><button class="btn btn-primary" onclick="drawLecturetteCard()">🎲 Draw 4-Topic Unseen Card</button></div>
          <div class="card"><div class="card-header"><h3 class="card-title">Group Discussion (GD)</h3><span class="badge good">${unseenGDCount}/${gdTopics.length} Unseen • 15m</span></div><div class="stack">${gdTopics.map((g, idx) => {
            const done = isGDDone(g);
            return `<div class="oir-q-card" style="margin:0;"><div class="flex-row" style="justify-content:space-between;margin-bottom:4px;"><span class="badge info">${esc(g.category)}</span><span class="badge ${done ? "good" : "warn"}">${done ? "Practiced" : "Unseen"}</span></div><div class="small" style="font-weight:600;margin-bottom:6px;">${esc(g.topic)}</div><div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="startGD(${idx})">Start 15m GD →</button><button class="btn btn-ghost btn-sm" onclick="copyGDTopic(${idx}, this)">📋 Copy Topic</button></div></div>`;
          }).join("")}</div></div>
        </div>
      </div>`;
    return;
  }
  const s = state.gtoSession;
  if (s.kind === "GPE") {
    el.innerHTML = `<div class="arena"><div class="arena-hud"><div><span class="badge info">GPE</span> <strong>${esc(s.item.title)} (${s.phase.toUpperCase()})</strong></div><div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('GTO', this)">📋 Copy Brief</button><div class="timer-box" id="gtoTimer">${fmtTime(s.remaining)}</div>${s.phase === "read" ? `<button class="btn btn-ghost btn-sm" onclick="sGPEWrite()">Skip to Write →</button>` : ""}<button class="btn btn-success" onclick="finishGTOAndSubmit()">Submit Plan →</button><button class="btn btn-ghost btn-sm" onclick="cancelGTO()">Exit</button></div></div>${s.item.map_svg ? `<div style="display:flex;justify-content:center;">${s.item.map_svg}</div>` : ""}<div class="card" style="background:#0d131a;"><p style="margin:0;line-height:1.65;">${esc(s.item.brief)}</p></div></div>`;
  } else if (s.kind === "GD") {
    el.innerHTML = `<div class="arena"><div class="arena-hud"><div><span class="badge good">GD</span> <strong>${esc(s.item.category)}</strong></div><div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('GTO', this)">📋 Copy Topic</button><div class="timer-box" id="gtoTimer">${fmtTime(s.remaining)}</div><button class="btn btn-success" onclick="finishGTOAndSubmit()">Submit GD Points →</button><button class="btn btn-ghost btn-sm" onclick="cancelGTO()">Exit</button></div></div><div class="projector-stage" style="text-align:left;align-items:flex-start;"><h2>${esc(s.item.topic)}</h2><ul>${(s.item.angles || []).map((a) => `<li>${esc(a)}</li>`).join("")}</ul></div></div>`;
  } else {
    el.innerHTML = `<div class="arena"><div class="arena-hud"><div><span class="badge warn">LECTURETTE</span> <strong>${s.phase.toUpperCase()}</strong></div><div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyActiveQuestions('GTO', this)">📋 Copy ${s.chosenTopic ? "Topic" : "Card"}</button><div class="timer-box" id="gtoTimer">${fmtTime(s.remaining)}</div>${s.phase === "prep" ? `<button class="btn btn-primary btn-sm" onclick="startLecturetteSpeech()">Start 3:00 Speech →</button>` : ""}<button class="btn btn-success" onclick="finishGTOAndSubmit()">Submit Notes →</button><button class="btn btn-ghost btn-sm" onclick="cancelGTO()">Exit</button></div></div>${s.phase === "pick" ? `<div class="grid-2">${s.card.map((t) => `<div class="card" style="background:var(--bg-elev);"><div class="badge info" style="margin-bottom:8px;">${esc(t.category)}</div><div style="font-size:17px;font-weight:700;margin-bottom:12px;">${esc(t.topic)}</div><button class="btn btn-primary btn-sm" onclick="pickLecturetteTopic('${esc(t.topic).replace(/'/g, "\\'")}')">Select &amp; Start 3:00 Prep</button></div>`).join("")}</div>` : `<div class="projector-stage"><div class="badge info" style="margin-bottom:10px;">${s.phase === "prep" ? "PREPARE POINTS (3m)" : "SPEAK EXTEMPORE (3m • BELL AT 2:30)"}</div><h1>${esc(s.chosenTopic)}</h1></div>`}</div>`;
  }
}
function startGPE(id) { const g = (state.materials?.doctrine?.gpe_scenarios || []).find((x) => x.id === id); if (!g) return; clearRunningTimer(); state.gtoSession = { kind: "GPE", item: g, phase: "read", remaining: 300, planned: 900, startedAt: Date.now() }; playCue(880, 180); renderCurrentView(); startGTOTimer(); }
function startRandomUnseenGPE() {
  const gpes = state.materials?.doctrine?.gpe_scenarios || [];
  if (!gpes.length) return;
  const seen = getSeen().gpeIds;
  const { selected } = pickUnseenPool(gpes, (g) => seen.has(String(g.id)) || seen.has(SSBStorage.normTextKey(g.title)), 1);
  if (selected[0]) startGPE(selected[0].id);
}
function startGD(idx) { const g = (state.materials?.doctrine?.gd_topics || [])[idx]; if (!g) return; clearRunningTimer(); state.gtoSession = { kind: "GD", item: g, phase: "discuss", remaining: 900, planned: 900, startedAt: Date.now() }; playCue(880, 180); renderCurrentView(); startGTOTimer(); }
function startRandomUnseenGD() {
  const gdTopics = state.materials?.doctrine?.gd_topics || [];
  if (!gdTopics.length) return;
  const seen = getSeen().gdTopics;
  const indexed = gdTopics.map((g, idx) => ({ g, idx }));
  const { selected } = pickUnseenPool(indexed, ({ g }) => seen.has(SSBStorage.normTextKey(g.topic)), 1);
  if (selected[0]) startGD(selected[0].idx);
}
function sGPEWrite() { if (state.gtoSession) { state.gtoSession.phase = "write"; state.gtoSession.remaining = 600; playCue(760, 220); renderCurrentView(); } }
function drawLecturetteCard() {
  const cats = state.materials?.doctrine?.lecturette_topics || [];
  const seen = getSeen().lecturetteTopics;
  const card = cats.map((c) => {
    const topics = c.topics || [];
    const { selected } = pickUnseenPool(topics, (t) => seen.has(SSBStorage.normTextKey(t)), 1);
    return { category: c.category, topic: selected[0] || topics[0] };
  });
  clearRunningTimer(); state.gtoSession = { kind: "LECTURETTE", card, chosenTopic: "", phase: "pick", remaining: 180, planned: 360, startedAt: Date.now() }; renderCurrentView();
}
function pickLecturetteTopic(topic) { if (!state.gtoSession) return; state.gtoSession.chosenTopic = topic; state.gtoSession.phase = "prep"; state.gtoSession.remaining = 180; state.gtoSession.startedAt = Date.now(); playCue(920, 180); renderCurrentView(); startGTOTimer(); }
function startLecturetteSpeech() { if (!state.gtoSession) return; state.gtoSession.phase = "speech"; state.gtoSession.remaining = 180; playCue(1000, 260); renderCurrentView(); }
function startGTOTimer() {
  clearRunningTimer();
  state.activeTimer = setInterval(() => {
    const s = state.gtoSession; if (!s) return clearRunningTimer();
    s.remaining -= 1; const tEl = document.getElementById("gtoTimer");
    if (tEl) { tEl.textContent = fmtTime(s.remaining); tEl.classList.toggle("urgent", s.remaining <= 30); }
    if (s.kind === "LECTURETTE" && s.phase === "speech" && s.remaining === 30) playCue(880, 160);
    if (s.remaining <= 0) {
      if (s.kind === "GPE" && s.phase === "read") sGPEWrite();
      else if (s.kind === "LECTURETTE" && s.phase === "prep") startLecturetteSpeech();
      else { playCue(580, 400); finishGTOAndSubmit(); }
    }
  }, 1000);
}
function cancelGTO() { clearRunningTimer(); state.gtoSession = null; renderCurrentView(); }
function finishGTOAndSubmit() {
  if (!state.gtoSession) return;
  clearRunningTimer();
  const s = state.gtoSession, actual = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
  state.gtoSession = null; renderCurrentView();
  if (s.kind === "GPE") openSubmitModal({ test_type: "GPE", deck_id: s.item.id, deck_name: s.item.title, duration_planned_sec: 900, duration_actual_sec: actual, total_items: 1, prompt_payload: { title: s.item.title, brief: s.item.brief, key_priorities: s.item.key_priorities }, hint: "Upload photo of your written GPE plan or paste below." });
  else if (s.kind === "GD") openSubmitModal({ test_type: "GD", deck_id: "gd_session", deck_name: s.item.topic, duration_planned_sec: 900, duration_actual_sec: actual, total_items: 1, prompt_payload: { category: s.item.category, topic: s.item.topic, angles: s.item.angles }, hint: "Upload photo of your GD points or type 3–4 balanced arguments." });
  else openSubmitModal({ test_type: "LECTURETTE", deck_id: "lecturette", deck_name: s.chosenTopic || "Lecturette", duration_planned_sec: 360, duration_actual_sec: actual, total_items: 1, prompt_payload: { topic: s.chosenTopic }, hint: "Upload photo of prep notes or type speech summary." });
}

// ---------- 9. PIQ & PI ----------
function isPIQuestionSeen(seenKeys, idx, q) {
  return seenKeys.has(`pi_q_${idx + 1}`) || seenKeys.has(SSBStorage.normTextKey(q));
}

function renderPIQ(el) {
  const piq = state.piq || {}, packs = state.materials?.doctrine?.pi_question_bank || [];
  const seenKeys = getSeen().piKeys;
  const allPI = [];
  packs.forEach((pack, pIdx) => {
    (pack.questions || []).forEach((q, qIdx) => {
      const idx = pIdx * 10 + qIdx;
      allPI.push({ category: pack.category, qIdx, idx, q, done: isPIQuestionSeen(seenKeys, idx, q) });
    });
  });
  const unseenPI = allPI.filter((x) => !x.done);
  const filterVal = state.filters.piq || "all";
  el.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header"><h3 class="card-title">Personal Information Questionnaire (PIQ)</h3><button class="btn btn-primary btn-sm" onclick="savePIQForm()">Save PIQ</button></div>
        <div class="form-stack">
          <div class="grid-2">
            <div><label class="field-label">Full Name</label><input class="input" id="piq_full_name" value="${esc(piq.full_name)}" /></div>
            <div><label class="field-label">Home Town &amp; State</label><input class="input" id="piq_home_town" value="${esc(piq.home_town)}" /></div>
            <div><label class="field-label">10th %</label><input class="input" id="piq_education_10th_pct" value="${esc(piq.education_10th_pct)}" /></div>
            <div><label class="field-label">12th %</label><input class="input" id="piq_education_12th_pct" value="${esc(piq.education_12th_pct)}" /></div>
            <div><label class="field-label">Degree / Stream</label><input class="input" id="piq_grad_stream" placeholder="e.g. B.Tech CSE / B.Sc / B.Com" value="${esc(piq.grad_stream)}" /></div>
            <div><label class="field-label">Cumulative % / CGPA</label><input class="input" id="piq_grad_pct" value="${esc(piq.grad_pct)}" /></div>
          </div>
          <div><label class="field-label">Hobbies &amp; Sports</label><input class="input" id="piq_hobbies" value="${esc(piq.hobbies)}" /></div>
          <div><label class="field-label">Positions of Responsibility</label><input class="input" id="piq_positions_of_responsibility" value="${esc(piq.positions_of_responsibility)}" /></div>
          <div><label class="field-label">Why Armed Forces?</label><textarea class="input" rows="2" id="piq_why_armed_forces">${esc(piq.why_armed_forces)}</textarea></div>
          <div class="grid-2">
            <div><label class="field-label">Strengths</label><input class="input" id="piq_strengths" value="${esc(piq.strengths)}" /></div>
            <div><label class="field-label">Workable Weaknesses</label><input class="input" id="piq_weaknesses" value="${esc(piq.weaknesses)}" /></div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h3 class="card-title">IO Rapid-Fire Question Bank</h3><div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="copyAllPIQuestions(this)">📋 Copy All Qs</button><span class="badge warn">PIQ-Aware</span></div></div>
        ${renderCoverageBanner({
          title: "IO Question Coverage",
          unseen: unseenPI.length,
          total: allPI.length,
          unitLabel: "Questions",
          doneLabel: "Answered",
          filterKey: "piq",
          counts: { total: allPI.length, unseen: unseenPI.length, done: allPI.length - unseenPI.length },
          resetTypes: "PI",
          actionsHtml: `<button class="btn btn-primary btn-sm" onclick="startRandomUnseenPI()">⚡ Random Unseen IO Q</button>`,
        })}
        <div class="stack" style="max-height:460px;overflow-y:auto;">
          ${packs.map((pack, pIdx) => {
            const items = (pack.questions || []).map((q, qIdx) => {
              const idx = pIdx * 10 + qIdx;
              const done = isPIQuestionSeen(seenKeys, idx, q);
              return { q, qIdx, idx, done };
            }).filter((x) => filterVal === "all" || (filterVal === "unseen" ? !x.done : x.done));
            if (!items.length) return "";
            return `<div><div class="badge info" style="margin-bottom:8px;">${esc(pack.category)}</div><div class="stack" style="gap:8px;">${items.map(({ q, qIdx, idx, done }) => `<div class="oir-q-card" style="margin:0;"><div class="flex-row" style="justify-content:space-between;margin-bottom:6px;"><span class="small" style="font-weight:600;flex:1;">Q${qIdx + 1}. ${esc(q)}</span><span class="badge ${done ? "good" : "info"}" style="flex-shrink:0;">${done ? "Answered" : "Unseen"}</span></div><div class="flex-row"><button class="btn btn-ghost btn-sm" onclick="openPISubmit(${idx}, '${esc(q).replace(/'/g, "\\'")}')">Write &amp; Evaluate →</button><button class="btn btn-ghost btn-sm" onclick="copyPIQuestion(${pIdx}, ${qIdx}, this)">📋 Copy</button></div></div>`).join("")}</div></div>`;
          }).join("") || `<div class="muted small">No IO questions match this filter.</div>`}
        </div>
      </div>
    </div>`;
}
function startRandomUnseenPI() {
  const packs = state.materials?.doctrine?.pi_question_bank || [];
  const seenKeys = getSeen().piKeys;
  const allPI = [];
  packs.forEach((pack, pIdx) => (pack.questions || []).forEach((q, qIdx) => allPI.push({ idx: pIdx * 10 + qIdx, q })));
  if (!allPI.length) return;
  const { selected } = pickUnseenPool(allPI, (x) => isPIQuestionSeen(seenKeys, x.idx, x.q), 1);
  if (selected[0]) openPISubmit(selected[0].idx, selected[0].q);
}
function savePIQForm() {
  const fields = ["full_name", "home_town", "education_10th_pct", "education_12th_pct", "grad_stream", "grad_pct", "hobbies", "positions_of_responsibility", "why_armed_forces", "strengths", "weaknesses"];
  const payload = { ...state.piq };
  fields.forEach((f) => { const el = document.getElementById(`piq_${f}`); if (el) payload[f] = el.value; });
  state.piq = SSBStorage.savePIQ(payload);
  alert("PIQ saved in this browser's localStorage!");
}
function openPISubmit(idx, question) {
  openSubmitModal({ test_type: "PI", deck_id: `pi_q_${idx + 1}`, deck_name: `Personal Interview Q${idx + 1}`, duration_planned_sec: 180, duration_actual_sec: 120, total_items: 1, prompt_payload: { question, piq: state.piq }, hint: "Type your crisp, structured IO answer or upload notes." });
}

// ---------- 10. RESEARCH & 11. CALLUP ----------
function renderResearch(el) {
  const doc = state.materials?.doctrine || {};
  el.innerHTML = `
    <div class="stack">
      <div class="card"><div class="card-header"><h3 class="card-title">5-Day SSB Assessment Architecture</h3><span class="badge info">Manasa • Vacha • Karmana</span></div><div class="grid-3">${(doc.schedule_5_days || []).map((d) => `<div class="card" style="background:var(--bg-elev);"><div class="badge warn" style="margin-bottom:6px;">${esc(d.day)}</div><div style="font-weight:700;margin-bottom:8px;">${esc(d.title)}</div><ul style="margin:0;padding-left:18px;font-size:12.5px;color:#cbd5e1;">${d.events.map((ev) => `<li style="margin-bottom:5px;">${esc(ev)}</li>`).join("")}</ul></div>`).join("")}</div></div>
      <div class="card"><div class="card-header"><h3 class="card-title">15 Officer-Like Qualities</h3></div><div class="grid-3">${(doc.olqs || []).map((o) => `<div class="oir-q-card" style="margin:0;"><div class="flex-row" style="justify-content:space-between;"><strong>${esc(o.code)} — ${esc(o.name)}</strong><span class="badge">${esc(o.factor.split(":")[0])}</span></div><p class="muted small" style="margin:6px 0 0;">${esc(o.desc)}</p></div>`).join("")}</div></div>
    </div>`;
}

const GENERIC_SSB_CHECKLIST = [
  { id: "gen_callup", category: "Call Letter", item: "Printed SSB Call-Up Letter & Admit Card (2 copies)" },
  { id: "gen_id", category: "Identity", item: "Original Aadhaar Card / Passport / Driving Licence + 2 photocopies" },
  { id: "gen_edu", category: "Education", item: "Original 10th, 12th, Graduation Marksheets & Degree/Bonafide + 2 self-attested sets" },
  { id: "gen_photos", category: "Photos", item: "25+ recent passport-size colour photos (light background)" },
  { id: "gen_forms", category: "Certificates", item: "Risk Certificate, Self-Declaration & TA/Indemnity Forms from call letter" },
  { id: "gen_kit", category: "Kit & Attire", item: "Formal dress (shirt, trousers, tie/blazer, black shoes) + 2 sets White PT dress & white sports shoes" },
];

function renderCallup(el) {
  const cu = state.callup;
  const hasKey = Boolean((state.config?.gemini_api_key || "").trim());
  if (!cu) {
    const doneGen = GENERIC_SSB_CHECKLIST.filter((i) => state.checklist[i.id]?.checked).length;
    el.innerHTML = `
      <div class="stack">
        <div class="card" style="background:linear-gradient(180deg, rgba(22,31,43,0.92), rgba(14,20,28,0.95));border-color:rgba(212,166,74,0.35);">
          <div class="card-header">
            <div>
              <h3 class="card-title">Personal Call-Up Letter Dossier</h3>
              <p class="muted small" style="margin:4px 0 0;">Works for any SSB entry (CDS, AFCAT, NDA, SSC Tech, TES, TGC, JAG, NCC). Upload your call-up PDF or photos and AI extracts your Board, Reporting Time, Orders, Cut-offs &amp; Personal Checklist.</p>
            </div>
            <div class="flex-row">
              <button class="btn btn-primary" onclick="openCallupModal()">📄 Upload Call-Up Letter (AI)</button>
              ${!hasKey ? `<button class="btn btn-ghost btn-sm" onclick="openSettingsModal()">⚙ Add Gemini Key</button>` : ""}
            </div>
          </div>
          <div class="grid-3">
            <div class="oir-q-card" style="margin:0;"><strong>1. Upload PDF / Photos</strong><p class="muted small" style="margin:6px 0 0;">Upload your official Call-Up Letter PDF, screenshots, or paste text inside the AI extractor modal.</p></div>
            <div class="oir-q-card" style="margin:0;"><strong>2. Auto-Extract Details</strong><p class="muted small" style="margin:6px 0 0;">Extracts Selection Board, reporting schedule, DigiLocker/document rules, and optionally updates Candidate Settings.</p></div>
            <div class="oir-q-card" style="margin:0;"><strong>3. Interactive Checklist</strong><p class="muted small" style="margin:6px 0 0;">Builds a tailored document &amp; kit checklist saved privately inside your browser.</p></div>
          </div>
        </div>
        <div class="card">
          <div class="card-header">
            <div><h3 class="card-title">Standard Universal SSB Checklist</h3><p class="muted small" style="margin:2px 0 0;">General baseline items across all SSB centres until you import your specific call-up letter.</p></div>
            <span class="badge ${doneGen === GENERIC_SSB_CHECKLIST.length ? "good" : "warn"}">${doneGen} / ${GENERIC_SSB_CHECKLIST.length} Ready</span>
          </div>
          <div class="grid-2">${GENERIC_SSB_CHECKLIST.map((it) => { const c = !!state.checklist[it.id]?.checked; return `<label class="chk-item ${c ? "done" : ""}"><input type="checkbox" ${c ? "checked" : ""} onchange="toggleChecklist('${esc(it.id)}', this.checked)" /><div><div class="badge" style="margin-bottom:4px;">${esc(it.category)}</div><div style="font-size:13px;">${esc(it.item)}</div></div></label>`; }).join("")}</div>
        </div>
      </div>`;
    return;
  }

  const items = Array.isArray(cu.checklist) && cu.checklist.length ? cu.checklist : GENERIC_SSB_CHECKLIST;
  const doneCount = items.filter((i) => state.checklist[i.id]?.checked).length;
  const orders = Array.isArray(cu.key_orders) ? cu.key_orders : [];
  const cutoffs = Array.isArray(cu.cutoffs) ? cu.cutoffs : [];

  el.innerHTML = `
    <div class="stack">
      <div class="card" style="padding:14px 16px;">
        <div class="flex-row" style="justify-content:space-between;">
          <div class="flex-row">
            <span class="badge good">IMPORTED CALL LETTER</span>
            <strong>${esc(cu.entry || "SSB Entry")}</strong>
            ${cu.centre ? `<span class="muted small">• ${esc(cu.centre)}</span>` : ""}
          </div>
          <div class="flex-row">
            <button class="btn btn-primary btn-sm" onclick="openCallupModal()">↻ Re-upload / Update</button>
            <button class="btn btn-ghost btn-sm" onclick="clearImportedCallup()">🗑 Clear Call Letter</button>
          </div>
        </div>
      </div>
      <div class="${cutoffs.length ? "grid-2" : "stack"}">
        <div class="card">
          <div class="card-header"><h3 class="card-title">${esc(cu.centre || "Selection Board")} — Reporting &amp; Orders</h3>${cu.entry ? `<span class="badge warn">${esc(cu.entry)}</span>` : ""}</div>
          <ul style="margin:0;padding-left:18px;line-height:1.8;color:#d6e0eb;">
            ${cu.centre ? `<li><strong>Venue / Board:</strong> ${esc(cu.centre)}</li>` : ""}
            ${cu.reporting_time ? `<li><strong>Reporting:</strong> ${esc(cu.reporting_time)}</li>` : ""}
            ${cu.batch_or_roll ? `<li><strong>Batch / Roll / Course:</strong> ${esc(cu.batch_or_roll)}</li>` : ""}
            ${orders.map((o) => `<li>${esc(o)}</li>`).join("")}
          </ul>
        </div>
        ${cutoffs.length ? `
          <div class="card">
            <div class="card-header"><h3 class="card-title">Extracted Cut-Offs / Eligibility</h3><span class="badge info">From Letter</span></div>
            <table class="tbl"><thead><tr><th>Stream / Branch</th><th>Cut Off / Criteria</th></tr></thead><tbody>${cutoffs.map((c) => `<tr><td>${esc(c.stream)}</td><td><strong>${esc(c.cutoff)}</strong></td></tr>`).join("")}</tbody></table>
          </div>` : ""}
      </div>
      <div class="card">
        <div class="card-header"><h3 class="card-title">Document &amp; Kit Checklist</h3><span class="badge ${doneCount === items.length ? "good" : "warn"}">${doneCount} / ${items.length} Ready</span></div>
        <div class="grid-2">${items.map((it) => { const c = !!state.checklist[it.id]?.checked; return `<label class="chk-item ${c ? "done" : ""}"><input type="checkbox" ${c ? "checked" : ""} onchange="toggleChecklist('${esc(it.id)}', this.checked)" /><div><div class="badge" style="margin-bottom:4px;">${esc(it.category || "Document")}</div><div style="font-size:13px;">${esc(it.item)}</div></div></label>`; }).join("")}</div>
      </div>
    </div>`;
}
function toggleChecklist(id, checked) { state.checklist = SSBStorage.setChecklistItem(id, checked); renderCurrentView(); }

function clearImportedCallup() {
  if (!confirm("Clear your imported call-up letter dossier from this browser?")) return;
  SSBStorage.clearCallup();
  state.callup = null;
  renderCurrentView();
}

let activeCallupAbortCtrl = null;
function cancelActiveCallupParse() {
  if (activeCallupAbortCtrl) {
    const t = document.getElementById("callupLoadingText");
    if (t) t.textContent = "Stopping Gemini AI...";
    activeCallupAbortCtrl.abort();
  }
}

function setupCallupDropzone() {
  const dz = document.getElementById("callupDropzone"), inp = document.getElementById("callupFileInput");
  if (!dz || !inp) return;
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("dragover"); if (e.dataTransfer.files?.length) handleCallupFiles(e.dataTransfer.files); });
  inp.addEventListener("change", (e) => { if (e.target.files?.length) handleCallupFiles(e.target.files); inp.value = ""; });
}

async function handleCallupFiles(fileList) {
  if (state.busy.callup) return;
  for (const file of fileList) {
    const dataUrl = await new Promise((resolve) => {
      const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(file);
    });
    const [hdr, b64] = String(dataUrl).split(",");
    const mime = (hdr.match(/data:(.*?);/) || [])[1] || file.type || "application/pdf";
    state.callupFiles.push({ name: file.name, mime_type: mime, base64: b64, sizeKb: Math.max(1, Math.round(file.size / 1024)) });
  }
  renderCallupFileList();
}

function removeCallupFile(idx) {
  if (state.busy.callup) return;
  state.callupFiles.splice(idx, 1);
  renderCallupFileList();
}

function renderCallupFileList() {
  const list = document.getElementById("callupFileList");
  if (!list) return;
  list.innerHTML = state.callupFiles.map((f, idx) => `
    <div class="oir-q-card flex-row" style="margin:0;justify-content:space-between;padding:8px 10px;">
      <span class="small"><strong>${esc(f.name)}</strong> <span class="muted">(${esc(f.mime_type)} • ${f.sizeKb} KB)</span></span>
      <button type="button" class="btn btn-ghost btn-sm" onclick="removeCallupFile(${idx})">✕</button>
    </div>`).join("");
}

function openCallupModal() {
  state.callupFiles = [];
  renderCallupFileList();
  const txt = document.getElementById("callupTextInput");
  const errBar = document.getElementById("callupErrorBar");
  const loadBar = document.getElementById("callupLoadingBar");
  if (txt) txt.value = "";
  if (errBar) { errBar.classList.add("hidden"); errBar.innerHTML = ""; }
  if (loadBar) loadBar.classList.add("hidden");
  document.getElementById("callupModal").classList.remove("hidden");
}

function closeCallupModal() {
  if (state.busy.callup) return;
  document.getElementById("callupModal").classList.add("hidden");
}

async function parseCallupLetterWithAI() {
  if (state.busy.callup) return;
  const errBar = document.getElementById("callupErrorBar");
  const loadBar = document.getElementById("callupLoadingBar");
  const btn = document.getElementById("btnParseCallup");
  if (errBar) { errBar.classList.add("hidden"); errBar.innerHTML = ""; }

  const hasKey = Boolean((state.config?.gemini_api_key || "").trim());
  const pasted = (document.getElementById("callupTextInput")?.value || "").trim();
  if (!hasKey) {
    if (errBar) {
      errBar.classList.remove("hidden");
      errBar.innerHTML = `Add your Gemini API key first so AI can read your call-up letter PDF/photos.
        <div class="flex-row" style="margin-top:8px;"><button class="btn btn-primary btn-sm" onclick="openSettingsModal()">⚙ Add Gemini Key</button></div>`;
    }
    return;
  }
  if (!state.callupFiles.length && !pasted) {
    if (errBar) {
      errBar.classList.remove("hidden");
      errBar.textContent = "Please upload your Call-Up Letter PDF/image or paste text first.";
    }
    return;
  }

  state.busy.callup = true;
  setModalBusy("callupModal", true);
  activeCallupAbortCtrl = new AbortController();
  if (btn) btn.textContent = "⏳ Extracting Call-Up Letter...";
  if (loadBar) loadBar.classList.remove("hidden");
  const ticker = createEvalTicker("callupLoading", {
    title: "Parsing Call-Up Letter with Gemini AI",
    detail: "Reading entry, reporting schedule, orders & document checklist",
    maxSec: state.callupFiles.length ? 75 : 45,
  }, true);

  try {
    const res = await SSBEvaluator.extractCallupWithGemini({
      files: state.callupFiles,
      pasted_text: pasted,
      signal: activeCallupAbortCtrl.signal,
      onStatus: (msg) => ticker.setMessage(msg),
    });
    if (res.userAborted) {
      if (errBar) {
        errBar.classList.remove("hidden");
        errBar.textContent = "Call-up letter extraction stopped.";
      }
      return;
    }
    if (!res.parsed) {
      throw new Error(res.error || "Failed to parse call-up letter.");
    }
    const cleanChecklist = (res.parsed.checklist || []).map((it, idx) => ({
      id: it.id || `cu_${Date.now()}_${idx}`,
      category: it.category || "Document",
      item: it.item || String(it),
    }));
    const saved = SSBStorage.saveCallup({ ...res.parsed, checklist: cleanChecklist });
    state.callup = saved;

    const syncProfile = document.getElementById("callupSyncProfile")?.checked;
    if (syncProfile && (saved.entry || saved.centre)) {
      const cfgPatch = {};
      if (saved.entry) cfgPatch.entry = saved.entry;
      if (saved.centre) cfgPatch.board = saved.centre;
      state.config = SSBStorage.saveConfig(cfgPatch);
      updateHeaderStats();
    }

    state.busy.callup = false;
    setModalBusy("callupModal", false);
    closeCallupModal();
    renderCurrentView();
  } catch (err) {
    if (errBar) {
      errBar.classList.remove("hidden");
      errBar.innerHTML = `⚠ ${esc(err.message)} <div class="flex-row" style="margin-top:8px;"><button class="btn btn-ghost btn-sm" onclick="openSettingsModal()">⚙ Change Model / API Key</button></div>`;
    }
  } finally {
    ticker.stop();
    activeCallupAbortCtrl = null;
    state.busy.callup = false;
    setModalBusy("callupModal", false);
    if (loadBar) loadBar.classList.add("hidden");
    if (btn) btn.textContent = "✦ Extract Dossier & Checklist with Gemini AI";
  }
}

// ---------- Paper Submission + Browser OCR / Gemini Multimodal ----------
function setupDropzone() {
  const dz = document.getElementById("paperDropzone"), inp = document.getElementById("paperFileInput");
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("dragover"); if (e.dataTransfer.files?.length) handlePaperFiles(e.dataTransfer.files); });
  inp.addEventListener("change", (e) => { if (e.target.files?.length) handlePaperFiles(e.target.files); });
  let draftTimer = null;
  const scheduleDraft = () => { clearTimeout(draftTimer); draftTimer = setTimeout(() => persistCurrentDraft(), 350); };
  ["submissionTextArea", "ppdtBoxChars", "ppdtBoxAction"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", scheduleDraft);
  });
}

async function persistCurrentDraft() {
  const s = state.pendingSubmission;
  if (!s) return;
  const textEl = document.getElementById("submissionTextArea");
  const charsEl = document.getElementById("ppdtBoxChars");
  const actEl = document.getElementById("ppdtBoxAction");
  const draft = {
    test_type: s.test_type,
    deck_id: s.deck_id,
    deck_name: s.deck_name,
    duration_planned_sec: s.duration_planned_sec,
    duration_actual_sec: s.duration_actual_sec,
    total_items: s.total_items,
    prompt_payload: s.prompt_payload,
    hint: s.hint || "",
    uploaded_images: (s.uploaded_images || []).map((i) => ({ name: i.name, mime_type: i.mime_type, dataUrl: i.dataUrl, base64: i.base64 })),
    ocr_text: s.ocr_text || "",
    ocr_confidence: s.ocr_confidence || 0,
    submitted_text: textEl ? textEl.value : (s.submitted_text || ""),
    ppdt_box: {
      characters: charsEl ? charsEl.value.trim() : (s.prompt_payload?.ppdt_box?.characters || ""),
      action: actEl ? actEl.value.trim() : (s.prompt_payload?.ppdt_box?.action || ""),
    },
  };
  try {
    state.pendingDraft = await SSBStorage.saveDraft(draft);
    renderDraftBanner();
  } catch (_) {}
}

function openSubmitModal(cfg, isRestore = false) {
  state.pendingSubmission = {
    ...cfg,
    uploaded_images: cfg.uploaded_images || [],
    ocr_text: cfg.ocr_text || "",
    ocr_confidence: cfg.ocr_confidence || 0,
  };
  document.getElementById("submitModalTitle").textContent = `Submit ${cfg.test_type} Paper for Assessment`;
  document.getElementById("submitModalSub").textContent = `${cfg.deck_name} • Elapsed: ${fmtTime(cfg.duration_actual_sec)}`;
  const copyPendingBtn = document.getElementById("btnCopyPendingQuestions");
  if (copyPendingBtn) copyPendingBtn.classList.toggle("hidden", SSBStorage.extractPromptLines(state.pendingSubmission).length === 0);
  document.getElementById("submissionFormatHint").textContent = cfg.hint || "";
  document.getElementById("submissionTextArea").value = cfg.submitted_text || "";
  const imgs = state.pendingSubmission.uploaded_images;
  document.getElementById("uploadedThumbList").innerHTML = imgs
    .map((im) => `<div class="thumb-item"><img src="${im.dataUrl}" /></div>`).join("");
  const statusBar = document.getElementById("ocrStatusBar");
  if (imgs.length) {
    statusBar.classList.remove("hidden");
    statusBar.textContent = `Restored ${imgs.length} handwritten sheet(s) from saved draft. Auto-saving changes.`;
    document.getElementById("btnManualTesseract").classList.remove("hidden");
  } else {
    statusBar.classList.add("hidden");
    document.getElementById("btnManualTesseract").classList.add("hidden");
  }
  document.getElementById("submitLoadingBar").classList.add("hidden");
  document.getElementById("submitErrorBar").classList.add("hidden");
  document.getElementById("ppdtBoxCapture").classList.toggle("hidden", cfg.test_type !== "PPDT");
  document.getElementById("ppdtBoxChars").value = cfg.ppdt_box?.characters || "";
  document.getElementById("ppdtBoxAction").value = cfg.ppdt_box?.action || "";
  setModalBusy("submitModal", false);
  document.getElementById("submitModal").classList.remove("hidden");
  if (!isRestore) persistCurrentDraft();
}

function closeSubmitModal() {
  if (state.busy.submitting || state.busy.ocr) return;
  document.getElementById("submitModal").classList.add("hidden");
}

async function saveAndCloseSubmitModal() {
  if (state.busy.submitting || state.busy.ocr) return;
  await persistCurrentDraft();
  document.getElementById("submitModal").classList.add("hidden");
  renderCurrentView();
}

async function discardAndCloseSubmitModal() {
  if (state.busy.submitting || state.busy.ocr) return;
  await discardPendingDraft();
  document.getElementById("submitModal").classList.add("hidden");
}

async function resumePendingDraft() {
  const d = state.pendingDraft || (await SSBStorage.getDraft());
  if (!d) return;
  openSubmitModal(d, true);
}

async function discardPendingDraft() {
  try {
    await SSBStorage.clearDraft();
  } catch (_) {}
  state.pendingDraft = null;
  state.pendingSubmission = null;
  renderDraftBanner();
  renderCurrentView();
}

let activeSubmitAbortCtrl = null;
let activeReEvalAbortCtrl = null;

/** Creates a live 1s status + timer + progress ticker for submit/re-eval loading panels. */
function createEvalTicker(prefix, initialStatus, showLimit = false) {
  const headlineEl = document.getElementById(`${prefix}Text`);
  const subEl = document.getElementById(`${prefix}Sub`);
  const timerEl = document.getElementById(`${prefix}Timer`);
  const fillEl = document.getElementById(`${prefix}Progress`);
  const fmtMMSS = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  let stateObj = typeof initialStatus === "string"
    ? { title: initialStatus, detail: "", maxSec: showLimit ? 75 : 0 }
    : { ...initialStatus };
  const totalStartedAt = Date.now();
  let stepStartedAt = totalStartedAt;
  let lastTitle = stateObj.title;

  const render = () => {
    const totalSec = Math.floor((Date.now() - totalStartedAt) / 1000);
    const stepSec = Math.floor((Date.now() - stepStartedAt) / 1000);
    if (headlineEl) headlineEl.textContent = stateObj.title || "Evaluating...";
    if (subEl) subEl.textContent = stateObj.detail || "";
    if (timerEl) {
      timerEl.textContent = stateObj.maxSec > 0
        ? `${fmtMMSS(totalSec)} / ${fmtMMSS(stateObj.maxSec)}`
        : fmtMMSS(totalSec);
    }
    if (fillEl) {
      const pct = stateObj.maxSec > 0
        ? Math.min(96, Math.max(8, Math.round((stepSec / stateObj.maxSec) * 92) + 6))
        : 100;
      fillEl.style.width = `${pct}%`;
    }
  };

  render();
  const timerId = setInterval(render, 1000);
  return {
    setMessage(next) {
      const norm = typeof next === "string"
        ? { title: next, detail: stateObj.detail, maxSec: stateObj.maxSec }
        : next;
      if (norm.title && norm.title !== lastTitle) {
        lastTitle = norm.title;
        stepStartedAt = Date.now();
      }
      stateObj = { ...stateObj, ...norm };
      render();
    },
    stop() { clearInterval(timerId); },
  };
}

function cancelActiveSubmitEval() {
  if (activeSubmitAbortCtrl) {
    const loadText = document.getElementById("submitLoadingText");
    const loadSub = document.getElementById("submitLoadingSub");
    if (loadText) loadText.textContent = "Stopping Gemini AI...";
    if (loadSub) loadSub.textContent = "Aborting in-flight network request";
    activeSubmitAbortCtrl.abort();
  }
}

function cancelActiveReEval() {
  if (activeReEvalAbortCtrl) {
    const loadText = document.getElementById("evalLoadingText");
    const loadSub = document.getElementById("evalLoadingSub");
    if (loadText) loadText.textContent = "Stopping Gemini AI...";
    if (loadSub) loadSub.textContent = "Aborting in-flight network request";
    activeReEvalAbortCtrl.abort();
  }
}

function setModalBusy(modalId, busy) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.querySelectorAll("button").forEach((b) => {
    if (busy && b.dataset.keepEnabled === "true") {
      b.disabled = false;
      return;
    }
    b.disabled = busy;
  });
}

async function handlePaperFiles(fileList) {
  const s = state.pendingSubmission; if (!s || state.busy.submitting || state.busy.ocr) return;
  const statusBar = document.getElementById("ocrStatusBar");
  statusBar.classList.remove("hidden");
  statusBar.textContent = "Loading selected sheet image(s)...";

  for (const file of fileList) {
    const dataUrl = await new Promise((resolve) => {
      const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(file);
    });
    const [hdr, b64] = String(dataUrl).split(",");
    const mime = (hdr.match(/data:(.*?);/) || [])[1] || "image/jpeg";
    s.uploaded_images.push({ name: file.name, mime_type: mime, base64: b64, dataUrl });
  }

  document.getElementById("uploadedThumbList").innerHTML = s.uploaded_images
    .map((im) => `<div class="thumb-item"><img src="${im.dataUrl}" /></div>`).join("");
  document.getElementById("btnManualTesseract").classList.remove("hidden");

  const hasGemini = Boolean((state.config?.gemini_api_key || "").trim());
  if (hasGemini) {
    statusBar.textContent = `${s.uploaded_images.length} handwritten sheet(s) staged for direct Gemini Multimodal Vision. Click "Run Browser OCR" if you also want text preview.`;
    await persistCurrentDraft();
  } else {
    await persistCurrentDraft();
    await runManualTesseract();
  }
}

async function runManualTesseract() {
  const s = state.pendingSubmission;
  if (!s || !s.uploaded_images.length || state.busy.ocr || state.busy.submitting) return;
  state.busy.ocr = true;
  setModalBusy("submitModal", true);
  const statusBar = document.getElementById("ocrStatusBar");
  statusBar.classList.remove("hidden");
  statusBar.innerHTML = `<div class="flex-row"><div class="spinner"></div><span>Running Tesseract.js OCR in your browser...</span></div>`;
  try {
    const { ocr_text, ocr_confidence } = await SSBEvaluator.runTesseractOCR(
      s.uploaded_images.map((i) => i.dataUrl),
      (msg) => { statusBar.innerHTML = `<div class="flex-row"><div class="spinner"></div><span>Tesseract.js OCR — ${esc(msg)}</span></div>`; }
    );
    const box = document.getElementById("submissionTextArea");
    const prevOcr = s.ocr_text || "";
    s.ocr_text = ocr_text;
    s.ocr_confidence = ocr_confidence;
    if (box.value.trim() === "" || box.value.trim() === prevOcr.trim()) {
      box.value = ocr_text;
    } else if (ocr_text) {
      box.value = [box.value.replace(prevOcr, "").trim(), ocr_text].filter(Boolean).join("\n\n");
    }
    if (ocr_text && ocr_confidence >= 0.65) {
      statusBar.textContent = `Tesseract.js OCR complete (${Math.round(ocr_confidence * 100)}% confidence). Review/edit on the right.`;
    } else {
      statusBar.textContent = `Low OCR confidence (${Math.round((ocr_confidence || 0) * 100)}%): Tesseract.js is designed for printed text, not cursive handwriting. Add a Gemini API key in Settings for direct handwriting reading, or use 🎤 Dictate Sheet / edit text on the right.`;
    }
  } catch (err) {
    statusBar.textContent = `OCR error: ${err.message}`;
  } finally {
    state.busy.ocr = false;
    setModalBusy("submitModal", false);
    await persistCurrentDraft();
  }
}

let activeSpeechRec = null;
function toggleVoiceDictation() {
  const btn = document.getElementById("btnVoiceDictate");
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    alert("Browser speech recognition is not supported here. Use Chrome/Safari or type/paste your answer.");
    return;
  }
  if (activeSpeechRec) {
    activeSpeechRec.stop();
    activeSpeechRec = null;
    if (btn) btn.textContent = "🎤 Dictate Sheet";
    return;
  }
  const rec = new SR();
  rec.lang = "en-IN";
  rec.continuous = true;
  rec.interimResults = false;
  rec.onresult = (ev) => {
    const box = document.getElementById("submissionTextArea");
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      if (ev.results[i].isFinal) {
        const line = ev.results[i][0].transcript.trim();
        if (line) box.value = box.value.trim() ? `${box.value.trim()}\n${line}` : line;
      }
    }
    persistCurrentDraft();
  };
  rec.onerror = () => {
    activeSpeechRec = null;
    if (btn) btn.textContent = "🎤 Dictate Sheet";
  };
  rec.onend = () => {
    activeSpeechRec = null;
    if (btn) btn.textContent = "🎤 Dictate Sheet";
  };
  activeSpeechRec = rec;
  rec.start();
  if (btn) btn.textContent = "⏹ Stop Dictating";
}

async function confirmSubmitForEvaluation(forceLocal = false) {
  const s = state.pendingSubmission;
  if (!s || state.busy.submitting || state.busy.ocr) return;
  const errBar = document.getElementById("submitErrorBar");
  const loadBar = document.getElementById("submitLoadingBar");
  const loadText = document.getElementById("submitLoadingText");
  if (errBar) errBar.classList.add("hidden");
  const text = document.getElementById("submissionTextArea").value.trim();
  const hasGemini = Boolean((state.config?.gemini_api_key || "").trim());
  if (!text && !s.uploaded_images.length) {
    if (errBar) {
      errBar.classList.remove("hidden");
      errBar.textContent = "Please upload your handwritten paper photo(s) or type/dictate your answer first.";
    }
    return;
  }
  if (!text && s.uploaded_images.length && (forceLocal || !hasGemini)) {
    if (errBar) {
      errBar.classList.remove("hidden");
      errBar.innerHTML = `No answer text found for Local Rubric evaluation. Wait for Tesseract OCR, click <strong>🎤 Dictate Sheet</strong>, or type your lines on the right.
        <div class="flex-row" style="margin-top:8px;">
          <button class="btn btn-ghost btn-sm" onclick="runManualTesseract()">↻ Run Browser OCR</button>
          <button class="btn btn-ghost btn-sm" onclick="openSettingsModal()">⚙ Add Gemini Key</button>
        </div>`;
    }
    return;
  }

  state.busy.submitting = true;
  setModalBusy("submitModal", true);
  activeSubmitAbortCtrl = new AbortController();
  const btn = document.getElementById("btnRunEvaluation");
  const btnLocal = document.getElementById("btnRunLocalEval");
  const cancelBtn = document.getElementById("btnCancelSubmitEval");
  if (cancelBtn) cancelBtn.classList.toggle("hidden", forceLocal || !hasGemini);
  btn.textContent = forceLocal ? "Evaluating Offline..." : "Evaluating with AI...";
  if (btnLocal && forceLocal) btnLocal.textContent = "Running Local Rubric...";
  const hasAnyImages = Boolean(s.uploaded_images.length || s.prompt_payload?.slide_images?.length || s.prompt_payload?.image_path);
  const initialStatus = forceLocal
    ? { title: "Running Local DIPR SSB Rubric", detail: "Instant browser scoring", maxSec: 0 }
    : hasGemini
    ? { title: "Starting Gemini AI Assessment", detail: "Auto-failover & request timeout enabled", maxSec: hasAnyImages ? 75 : 45 }
    : { title: "Running Local DIPR SSB Rubric", detail: "Offline scoring active", maxSec: 0 };
  if (loadBar) loadBar.classList.remove("hidden");
  const ticker = createEvalTicker("submitLoading", initialStatus, !forceLocal && hasGemini);
  if (s.test_type === "PPDT") {
    s.prompt_payload.ppdt_box = {
      characters: document.getElementById("ppdtBoxChars").value.trim(),
      action: document.getElementById("ppdtBoxAction").value.trim(),
    };
  }
  await persistCurrentDraft();

  try {
    const ev = await SSBEvaluator.evaluateSubmission({
      test_type: s.test_type,
      prompt_payload: s.prompt_payload,
      submitted_text: text || s.ocr_text || "(Handwritten Sheet Photo Submitted)",
      uploaded_images: s.uploaded_images,
      planned_sec: s.duration_planned_sec,
      actual_sec: s.duration_actual_sec,
      ebookMap: state.ebookMap,
      force_local: forceLocal,
      signal: activeSubmitAbortCtrl.signal,
      onStatus: (msg) => ticker.setMessage(msg),
    });
    if (ev?.user_aborted) {
      if (errBar) {
        errBar.classList.remove("hidden");
        errBar.innerHTML = `<div>AI evaluation stopped. Your draft is saved — choose <strong>Evaluate Without AI (Local Rubric)</strong> or retry Gemini AI below.</div>`;
      }
      return;
    }
    const saved = await SSBStorage.saveAttempt({
      test_type: s.test_type, deck_id: s.deck_id, deck_name: s.deck_name,
      mode: s.uploaded_images.length ? "paper-photo" : "typed",
      duration_planned_sec: s.duration_planned_sec, duration_actual_sec: s.duration_actual_sec,
      total_items: s.total_items, attempted_items: Number(ev.attempted_items || 0),
      prompt_payload: s.prompt_payload,
      submitted_text: text || s.ocr_text || "",
      ocr_text: s.ocr_text || "", ocr_confidence: s.ocr_confidence || 0,
      uploaded_images: s.uploaded_images.map((i) => ({ name: i.name, mime_type: i.mime_type, dataUrl: i.dataUrl, base64: i.base64 })),
      evaluator_engine: ev.evaluator_engine, overall_score: Number(ev.overall_score || 0),
      verdict: ev.verdict || "", olq_scores: ev.olq_scores || {}, evaluation: ev,
    });
    await SSBStorage.clearDraft();
    state.pendingDraft = null;
    state.pendingSubmission = null;
    state.busy.submitting = false;
    setModalBusy("submitModal", false);
    closeSubmitModal();
    await refreshProgress();
    renderCurrentView();
    openEvalModal(saved);
  } catch (err) {
    if (errBar) {
      errBar.classList.remove("hidden");
      errBar.innerHTML = `<div>⚠ Evaluation error: ${esc(err.message)}</div>
        <div class="flex-row" style="margin-top:8px;">
          <button class="btn btn-primary btn-sm" onclick="confirmSubmitForEvaluation(false)">↻ Retry AI Evaluation</button>
          <button class="btn btn-ghost btn-sm" onclick="confirmSubmitForEvaluation(true)">Evaluate Without AI (Local Rubric)</button>
        </div>`;
    } else {
      alert("Evaluation failed: " + err.message);
    }
  } finally {
    ticker.stop();
    activeSubmitAbortCtrl = null;
    state.busy.submitting = false;
    setModalBusy("submitModal", false);
    if (loadBar) loadBar.classList.add("hidden");
    btn.textContent = "Run SSB Assessor Evaluation →";
    if (btnLocal) btnLocal.textContent = "Evaluate Without AI (Local Rubric)";
  }
}

// ---------- Evaluation Report Modal ----------
async function inspectAttempt(id) {
  const att = await SSBStorage.getAttempt(id);
  if (att) openEvalModal(att);
}

function openEvalModal(att) {
  state.currentInspectAttemptId = att.id;
  const ev = att.evaluation || {};
  document.getElementById("evalModalTitle").textContent = `${att.test_type} Judgment — ${att.deck_name || ""}`;
  document.getElementById("evalModalMeta").textContent =
    `Attempt #${att.id} • Score: ${att.overall_score}/10 • ${att.attempted_items}/${att.total_items} items • Time: ${fmtTime(att.duration_actual_sec)} • Engine: ${att.evaluator_engine}`;

  const promptLines = SSBStorage.extractPromptLines(att);
  const photoThumbs = (att.uploaded_images || []).map((im) =>
    `<img src="${esc(im.dataUrl)}" alt="Submitted sheet" style="max-height:110px;border-radius:6px;border:1px solid #2b3847;" />`
  ).join("");
  const metricsRows = Object.entries(ev.metrics || {}).map(([k, v]) => `<div class="badge">${esc(k)}: <strong>${esc(v)}</strong></div>`).join(" ");
  const itemRows = (ev.item_feedback || []).slice(0, 60).map((it) => `
    <tr><td style="width:24%;"><strong>${esc(it.item)}</strong></td><td style="width:28%;">${esc(it.user_response)}</td><td style="width:28%;color:#a9d9a4;">${esc(it.expected)}</td><td style="width:20%;"><span class="badge ${it.status === "strong" || it.status === "correct" ? "good" : it.status === "skipped" ? "warn" : "bad"}">${esc(it.status)}</span><div class="muted small" style="margin-top:4px;">${esc(it.note)}</div></td></tr>
  `).join("");

  const topLoadBar = document.getElementById("evalLoadingBar");
  if (topLoadBar) topLoadBar.classList.add("hidden");
  document.getElementById("evalModalBody").innerHTML = `
    <div class="stack">
      ${ev.gemini_error ? `
        <div class="card" style="background:var(--danger-soft);border-color:rgba(224,108,108,0.45);padding:12px 14px;">
          <div style="color:#fca5a5;font-size:12.5px;margin-bottom:8px;">
            <strong>⚠ Gemini AI Error:</strong> ${esc(ev.gemini_error)} — currently showing Local SSB Rubric fallback.
          </div>
          <div class="flex-row">
            <button class="btn btn-primary btn-sm" onclick="reEvaluateCurrentAttempt(false)">↻ Retry with Gemini AI</button>
            <button class="btn btn-ghost btn-sm" onclick="reEvaluateCurrentAttempt(true)">Evaluate Without AI (Local Rubric)</button>
            <button class="btn btn-ghost btn-sm" onclick="openSettingsModal()">⚙ Change Model / API Key</button>
            <button class="btn btn-ghost btn-sm" onclick="copyReportForChat(state.currentInspectAttemptId, this)">📋 Copy for AI Chat</button>
          </div>
        </div>` : ""}
      <div class="card" style="background:var(--bg-elev);">
        <div class="flex-row" style="justify-content:space-between;"><div><div class="kpi-label">Assessor Verdict</div><h3 style="margin:4px 0;color:var(--accent);">${esc(att.verdict)}</h3></div><div class="timer-box" style="font-size:26px;min-width:110px;">${att.overall_score}/10</div></div>
        <div class="flex-row" style="margin-top:10px;">${metricsRows}</div>
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h4 class="card-title" style="color:var(--olive);">Observed Strengths</h4></div>
          <ul style="margin:0;padding-left:18px;">${(ev.strengths || []).map((s) => `<li style="margin-bottom:6px;">${esc(s)}</li>`).join("")}</ul>
          <hr class="sep" />
          <div class="card-header"><h4 class="card-title" style="color:var(--danger);">Where to Improve / Red Flags</h4></div>
          <ul style="margin:0;padding-left:18px;">${(ev.areas_to_improve || []).map((s) => `<li style="margin-bottom:6px;">${esc(s)}</li>`).join("")}</ul>
          ${ev.next_drill ? `<div class="ocr-status" style="margin-top:12px;"><strong>Next Drill:</strong> ${esc(ev.next_drill)}</div>` : ""}
        </div>
        <div class="card"><div class="card-header"><h4 class="card-title">15-OLQ Breakdown</h4></div>${renderOLQRadarSVG(att.olq_scores)}</div>
      </div>
      ${(promptLines.length || photoThumbs) ? `
        <details class="card" style="background:var(--bg-elev);" open>
          <summary style="cursor:pointer;font-weight:700;font-size:13.5px;">Questions / Prompts Asked (${promptLines.length})${photoThumbs ? " &amp; Submitted Sheet Photo(s)" : ""}</summary>
          ${promptLines.length ? `<div class="flex-row" style="justify-content:space-between;margin-top:8px;"><span class="muted small">Saved prompts from this attempt:</span><button type="button" class="btn btn-ghost btn-sm" onclick="copyEvalQuestions(state.currentInspectAttemptId, this)">📋 Copy Questions</button></div>` : ""}
          ${photoThumbs ? `<div class="flex-row" style="margin-top:10px;">${photoThumbs}</div>` : ""}
          ${promptLines.length ? `<div style="max-height:220px;overflow-y:auto;margin-top:8px;display:flex;flex-direction:column;gap:4px;">${promptLines.map((ln) => `<div class="small" style="padding:4px 8px;border-radius:6px;background:#0c1117;border:1px solid #1e2835;">${esc(ln)}</div>`).join("")}</div>` : ""}
        </details>` : ""}
      ${itemRows ? `<div class="card"><div class="card-header"><h4 class="card-title">Item-by-Item Feedback &amp; Officer Model Corrections</h4></div><div class="table-wrap" style="max-height:360px;overflow-y:auto;"><table class="tbl"><thead><tr><th>Prompt</th><th>Your Response</th><th>Officer Model</th><th>Judgment</th></tr></thead><tbody>${itemRows}</tbody></table></div></div>` : ""}
    </div>`;
  setModalBusy("evalModal", false);
  document.getElementById("evalModal").classList.remove("hidden");
}
function closeEvalModal() {
  if (state.busy.reEval) return;
  document.getElementById("evalModal").classList.add("hidden");
}

async function reEvaluateCurrentAttempt(forceLocal = false) {
  if (!state.currentInspectAttemptId || state.busy.reEval) return;
  state.busy.reEval = true;
  setModalBusy("evalModal", true);
  activeReEvalAbortCtrl = new AbortController();
  const btn = document.getElementById("btnReEvalGemini");
  const btnLocal = document.getElementById("btnReEvalLocal");
  const cancelBtn = document.getElementById("btnCancelReEval");
  const loadBar = document.getElementById("evalLoadingBar");
  const loadText = document.getElementById("evalLoadingText");
  if (cancelBtn) cancelBtn.classList.toggle("hidden", forceLocal);
  if (btn) btn.textContent = forceLocal ? "↻ Retry with AI" : "⏳ Evaluating AI...";
  if (btnLocal && forceLocal) btnLocal.textContent = "⏳ Running Local...";
  const initialStatus = forceLocal
    ? { title: "Re-evaluating Offline", detail: "Tesseract OCR + Local DIPR SSB Rubric", maxSec: 0 }
    : { title: "Starting Gemini AI Re-evaluation", detail: "Auto-failover & request timeout enabled", maxSec: 75 };
  if (loadBar) loadBar.classList.remove("hidden");
  const ticker = createEvalTicker("evalLoading", initialStatus, !forceLocal);
  try {
    const att = await SSBStorage.getAttempt(state.currentInspectAttemptId);
    if (!att) return;
    let textToUse = att.submitted_text || "";
    if (forceLocal && (!textToUse || textToUse === "(Handwritten Sheet Photo Submitted)") && (att.uploaded_images || []).length) {
      try {
        const ocr = await SSBEvaluator.runTesseractOCR(att.uploaded_images.map((i) => i.dataUrl));
        if (ocr.ocr_text) textToUse = ocr.ocr_text;
      } catch (_) {}
    }
    const ev = await SSBEvaluator.evaluateSubmission({
      test_type: att.test_type, prompt_payload: att.prompt_payload,
      submitted_text: textToUse || "(Handwritten Sheet Photo Submitted)", uploaded_images: att.uploaded_images || [],
      planned_sec: att.duration_planned_sec, actual_sec: att.duration_actual_sec,
      ebookMap: state.ebookMap,
      force_local: forceLocal,
      signal: activeReEvalAbortCtrl.signal,
      onStatus: (msg) => ticker.setMessage(msg),
    });
    if (ev?.user_aborted) return;
    const updated = {
      ...att,
      submitted_text: textToUse,
      evaluator_engine: ev.evaluator_engine,
      overall_score: Number(ev.overall_score || 0),
      verdict: ev.verdict || "",
      olq_scores: ev.olq_scores || {},
      attempted_items: Number(ev.attempted_items ?? att.attempted_items),
      evaluation: ev,
    };
    await SSBStorage.updateAttempt(updated);
    await refreshProgress();
    state.busy.reEval = false;
    openEvalModal(updated);
    renderCurrentView();
  } catch (err) {
    alert("Re-evaluation error: " + err.message);
  } finally {
    ticker.stop();
    activeReEvalAbortCtrl = null;
    state.busy.reEval = false;
    setModalBusy("evalModal", false);
    if (loadBar) loadBar.classList.add("hidden");
    if (btn) btn.textContent = "↻ Retry with AI";
    if (btnLocal) btnLocal.textContent = "Evaluate Without AI";
  }
}

async function copyTextWithFeedback(text, btnEl, successLabel = "✓ Copied!", fallbackTitle = "Copy Text:") {
  const orig = btnEl ? btnEl.textContent : "";
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      if (btnEl) {
        btnEl.textContent = successLabel;
        setTimeout(() => { btnEl.textContent = orig; }, 2200);
      }
    } else {
      prompt(fallbackTitle, text);
    }
  } catch (err) {
    alert("Copy failed: " + err.message);
  }
}

async function copyReportForChat(attemptId, btnEl) {
  try {
    const md = await SSBStorage.exportProgressMarkdown(attemptId);
    await copyTextWithFeedback(md, btnEl, "✓ Copied for Chat!", "Copy your SSB Progress Brief:");
  } catch (err) { alert("Copy failed: " + err.message); }
}

function formatOIRCopyText(questions, title = "OIR Questions") {
  const lines = (questions || []).map((q) => {
    const opts = Object.entries(q.options || {});
    const optLine = opts.length
      ? "\n   " + opts.map(([k, v]) => `${k.toUpperCase()}. ${v}`).join(" | ")
      : " [Blank Input]";
    const visualTag = (q.image || q.svg) ? " [Visual diagram in app]" : "";
    return `Q${q.num}. ${q.prompt || ""}${visualTag}${optLine}`;
  });
  return `# ${title} (${lines.length} Questions)\n\n${lines.join("\n\n")}`;
}

const formatGPEText = (g) => `# GPE — ${g.title}\n\n${g.brief}`;
const formatGDText = (g) => {
  const angles = (g.angles || []).map((a) => `- ${a}`).join("\n");
  return `# GD (${g.category}) — ${g.topic}${angles ? `\n\nKey Angles:\n${angles}` : ""}`;
};
const formatPromptRecord = (rec) => {
  if (!rec) return "";
  if (rec.test_type === "OIR" && rec.prompt_payload?.questions?.length) {
    return formatOIRCopyText(rec.prompt_payload.questions, rec.deck_name || "OIR Test");
  }
  const lines = SSBStorage.extractPromptLines(rec);
  return lines.length ? `# ${rec.test_type} — ${rec.deck_name || ""}\n\n${lines.join("\n")}` : "";
};

function formatSessionQuestions(kind) {
  if (kind === "OIR" && state.oirSession?.set) {
    return formatOIRCopyText(state.oirSession.set.questions, state.oirSession.set.name || "OIR Test");
  }
  if (kind === "WAT" && state.watSession) {
    return `# WAT — ${state.watSession.name}\n\n` + state.watSession.words.map((w, i) => `${i + 1}. ${w}`).join("\n");
  }
  if (kind === "SRT" && state.srtSession) {
    return `# SRT — ${state.srtSession.name}\n\n` + state.srtSession.situations.map((sit, i) => `${i + 1}. ${sit.text}`).join("\n");
  }
  if (kind === "SDT") {
    return "# Self-Description Test (SDT) — 5 Perspectives\n1. Parents' Opinion (expectations & family role)\n2. Teachers' / Superiors' Opinion (work ethic & teamwork)\n3. Friends' Opinion (reliability & social traits)\n4. Self Opinion (strengths & workable weaknesses)\n5. Qualities to Improve (active self-development)";
  }
  if (kind === "GTO" && state.gtoSession) {
    const s = state.gtoSession;
    if (s.kind === "GPE") return formatGPEText(s.item);
    if (s.kind === "GD") return formatGDText(s.item);
    if (s.chosenTopic) return `# Lecturette Topic\n\n${s.chosenTopic}`;
    return `# Lecturette Card (4 Topics)\n\n` + (s.card || []).map((t, i) => `${i + 1}. [${t.category}] ${t.topic}`).join("\n");
  }
  return "";
}

async function copyActiveQuestions(kind, btnEl) {
  const text = formatSessionQuestions(kind);
  if (text) await copyTextWithFeedback(text, btnEl, "✓ Copied!", "Copy Questions:");
}

async function copyPendingSubmissionQuestions(btnEl) {
  const text = formatPromptRecord(state.pendingSubmission);
  if (text) await copyTextWithFeedback(text, btnEl, "✓ Copied!", "Copy Questions:");
}

async function copyEvalQuestions(attemptId, btnEl) {
  const text = formatPromptRecord(await SSBStorage.getAttempt(attemptId));
  if (text) await copyTextWithFeedback(text, btnEl, "✓ Copied!", "Copy Questions:");
}

async function copyOIRSetQuestions(setId, btnEl) {
  const s = (state.materials?.oir || []).find((x) => x.id === setId);
  if (s) await copyTextWithFeedback(formatOIRCopyText(s.questions, s.name), btnEl, "✓ Copied!", "Copy OIR Questions:");
}

async function copyWATDeckWords(deckId, btnEl) {
  const d = (state.materials?.wat?.decks || []).find((x) => x.id === deckId);
  if (d) await copyTextWithFeedback(`# WAT — ${d.name}\n\n${(d.words || []).map((w, i) => `${i + 1}. ${w}`).join("\n")}`, btnEl, "✓ Copied!", "Copy WAT Words:");
}

async function copySRTDeckQuestions(deckId, btnEl) {
  const d = (state.materials?.srt || []).find((x) => x.id === deckId);
  if (d) await copyTextWithFeedback(`# SRT — ${d.name}\n\n${(d.situations || []).map((sit, i) => `${i + 1}. ${sit.text}`).join("\n")}`, btnEl, "✓ Copied!", "Copy SRT Situations:");
}

async function copyGPEBrief(id, btnEl) {
  const g = (state.materials?.doctrine?.gpe_scenarios || []).find((x) => x.id === id);
  if (g) await copyTextWithFeedback(formatGPEText(g), btnEl, "✓ Copied!", "Copy GPE Scenario:");
}

async function copyGDTopic(idx, btnEl) {
  const g = (state.materials?.doctrine?.gd_topics || [])[idx];
  if (g) await copyTextWithFeedback(formatGDText(g), btnEl, "✓ Copied!", "Copy GD Topic:");
}

async function copyPIQuestion(pIdx, qIdx, btnEl) {
  const pack = (state.materials?.doctrine?.pi_question_bank || [])[pIdx];
  const q = pack?.questions?.[qIdx];
  if (q) await copyTextWithFeedback(`[${pack.category}] ${q}`, btnEl, "✓ Copied!", "Copy Interview Question:");
}

async function copyAllPIQuestions(btnEl) {
  const packs = state.materials?.doctrine?.pi_question_bank || [];
  const lines = packs.map((p) => `## ${p.category}\n${(p.questions || []).map((q, i) => `${i + 1}. ${q}`).join("\n")}`);
  if (lines.length) await copyTextWithFeedback(`# SSB Personal Interview Question Bank\n\n${lines.join("\n\n")}`, btnEl, "✓ Copied!", "Copy IO Questions:");
}

async function downloadMarkdownReport(attemptId) {
  const md = await SSBStorage.exportProgressMarkdown(attemptId);
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = attemptId ? `ssb_attempt_${attemptId}.md` : "ssb_progress_dossier.md";
  a.click();
}

// ---------- Settings & Backup ----------
function openSettingsModal() {
  const c = state.config || {};
  document.getElementById("cfgName").value = c.candidate_name || "";
  document.getElementById("cfgEntry").value = c.entry || "";
  document.getElementById("cfgBoard").value = c.board || "";
  document.getElementById("cfgGeminiKey").value = c.gemini_api_key || "";
  const mdl = c.gemini_model || "gemini-3.8-flash";
  const sel = document.getElementById("cfgGeminiModel");
  if ([...sel.options].some((o) => o.value === mdl)) sel.value = mdl;
  document.getElementById("cfgGeminiModelCustom").value = mdl;
  document.getElementById("settingsModal").classList.remove("hidden");
}
function closeSettingsModal() { document.getElementById("settingsModal").classList.add("hidden"); }
function saveSettings() {
  const customMdl = document.getElementById("cfgGeminiModelCustom").value.trim();
  const selMdl = document.getElementById("cfgGeminiModel").value;
  state.config = SSBStorage.saveConfig({
    candidate_name: document.getElementById("cfgName").value.trim() || "Candidate",
    entry: document.getElementById("cfgEntry").value.trim(),
    board: document.getElementById("cfgBoard").value.trim(),
    gemini_api_key: document.getElementById("cfgGeminiKey").value.trim(),
    gemini_model: customMdl || selMdl || "gemini-3.8-flash",
  });
  updateHeaderStats();
  closeSettingsModal();
}

async function fetchAvailableGeminiModels(btnEl) {
  if (state.busy.models) return;
  const key = document.getElementById("cfgGeminiKey").value.trim();
  if (!key) { alert("Paste your Gemini API key first."); return; }
  state.busy.models = true;
  const orig = btnEl.textContent;
  const btnSave = document.getElementById("btnSaveSettings");
  btnEl.disabled = true; btnEl.textContent = "⏳ Testing & Loading...";
  if (btnSave) btnSave.disabled = true;
  try {
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const allModels = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/i.test(m.name))
      .map((m) => m.name.replace(/^models\//, ""));
    // Prioritize modern Gemini 3.x/4.x models over legacy 1.x/2.x (which 404 for new keys)
    const modern = allModels.filter((m) => !/^gemini-(1|2)\./i.test(m));
    const displayList = modern.length ? modern : allModels;
    if (!displayList.length) throw new Error("No generateContent Gemini models returned for this key.");

    const sel = document.getElementById("cfgGeminiModel");
    sel.innerHTML = displayList.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");

    // Probe preferred candidates with a tiny 1-word test so the selected model is guaranteed live
    const probeOrder = [
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
      "gemini-3.1-pro-preview",
      ...displayList.filter((m) => /flash|hydrogen/i.test(m)),
      ...displayList,
    ].filter((v, i, a) => displayList.includes(v) && a.indexOf(v) === i);

    let verified = displayList[0];
    for (const candidate of probeOrder.slice(0, 6)) {
      try {
        const probeResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "OK" }] }] }),
          }
        );
        if (probeResp.ok) { verified = candidate; break; }
      } catch (_) {}
    }

    sel.value = verified;
    document.getElementById("cfgGeminiModelCustom").value = verified;
    btnEl.textContent = `✓ Verified: ${verified}`;
    setTimeout(() => { btnEl.textContent = orig; }, 3200);
  } catch (err) {
    alert("Could not load models: " + err.message);
    btnEl.textContent = orig;
  } finally {
    state.busy.models = false;
    btnEl.disabled = false;
    if (btnSave) btnSave.disabled = false;
  }
}

async function downloadBackupJSON() {
  const json = await SSBStorage.exportAllBackup();
  const blob = new Blob([json], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ssb_prep_backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

async function restoreBackupJSON(inp) {
  if (state.busy.restoring) return;
  const file = inp.files?.[0]; if (!file) return;
  state.busy.restoring = true;
  setModalBusy("settingsModal", true);
  try {
    const txt = await file.text();
    await SSBStorage.importAllBackup(txt);
    state.piq = SSBStorage.getPIQ();
    state.checklist = SSBStorage.getChecklist();
    state.callup = SSBStorage.getCallup();
    state.config = SSBStorage.loadConfig();
    await refreshProgress();
    const initialTab = (window.location.hash || "").replace(/^#/, "");
    if (initialTab && TAB_META[initialTab]) {
      switchTab(initialTab);
    } else {
      renderCurrentView();
    }
    alert("Backup restored into this browser!");
  } catch (err) { alert("Restore failed: " + err.message); }
  finally {
    state.busy.restoring = false;
    setModalBusy("settingsModal", false);
    inp.value = "";
  }
}

window.addEventListener("DOMContentLoaded", init);
