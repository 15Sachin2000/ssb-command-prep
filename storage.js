/* Isolated per-browser persistence: IndexedDB (attempts + photos) & localStorage (config, PIQ, checklist, user API key) */

const SSBStorage = (() => {
  const DB_NAME = "ssb_command_prep_v1";
  const DB_VER = 2;
  const STORE_ATTEMPTS = "attempts";
  const STORE_DRAFTS = "drafts";

  const LS_CONFIG = "ssb_prep_config_v1";
  const LS_PIQ = "ssb_prep_piq_v1";
  const LS_CHECKLIST = "ssb_prep_checklist_v1";
  const LS_CALLUP = "ssb_prep_callup_v1";

  const OLQ_CODES = [
    "EI", "RA", "OA", "PE",
    "SA", "CO", "SR",
    "IN", "SC", "SD", "IG", "LI",
    "DE", "CU", "ST",
  ];

  const OLQ_FACTORS = {
    "Factor I: Planning & Organising": ["EI", "RA", "OA", "PE"],
    "Factor II: Social Adjustment": ["SA", "CO", "SR"],
    "Factor III: Social Effectiveness": ["IN", "SC", "SD", "IG", "LI"],
    "Factor IV: Dynamic": ["DE", "CU", "ST"],
  };

  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ATTEMPTS)) {
          db.createObjectStore(STORE_ATTEMPTS, { keyPath: "id", autoIncrement: true });
        }
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(LS_CONFIG);
      if (raw) {
        const cfg = JSON.parse(raw);
        if (!cfg.gemini_model || /^gemini-(1|2)\./i.test(cfg.gemini_model)) {
          cfg.gemini_model = cfg.gemini_model === "gemini-2.5-pro" ? "gemini-3.1-pro-preview" : "gemini-3.8-flash";
        }
        // Clean legacy hardcoded defaults from earlier versions unless user explicitly customized them
        if (!cfg.custom_profile_saved) {
          if (cfg.entry === "SSC (Tech)-68 (Apr 2027)") cfg.entry = "";
          if (cfg.board === "Selection Centre North, Jalandhar") cfg.board = "";
        }
        return cfg;
      }
    } catch (_) {}
    return {
      candidate_name: "Candidate",
      entry: "",
      board: "",
      gemini_api_key: "",
      gemini_model: "gemini-3.8-flash",
    };
  }

  function saveConfig(cfg) {
    const hasProfileEdit = "entry" in (cfg || {}) || "board" in (cfg || {});
    const merged = {
      ...loadConfig(),
      ...cfg,
      ...(hasProfileEdit ? { custom_profile_saved: true } : {}),
    };
    localStorage.setItem(LS_CONFIG, JSON.stringify(merged));
    return merged;
  }

  function getPIQ() {
    try {
      const raw = localStorage.getItem(LS_PIQ);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      full_name: "", father_name: "", mother_name: "", dob: "", home_town: "",
      education_10th_pct: "", education_12th_pct: "", grad_stream: "",
      grad_pct: "", hobbies: "", sports: "", extracurricular: "",
      positions_of_responsibility: "", ncc_experience: "No", previous_attempts: "0",
      why_armed_forces: "", strengths: "", weaknesses: "",
    };
  }

  function savePIQ(data) {
    localStorage.setItem(LS_PIQ, JSON.stringify(data));
    return data;
  }

  function getChecklist() {
    try {
      const raw = localStorage.getItem(LS_CHECKLIST);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function getCallup() {
    try {
      const raw = localStorage.getItem(LS_CALLUP);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function saveCallup(data) {
    const record = { ...data, updated_at: new Date().toISOString() };
    localStorage.setItem(LS_CALLUP, JSON.stringify(record));
    return record;
  }

  function clearCallup() {
    localStorage.removeItem(LS_CALLUP);
    return null;
  }

  function setChecklistItem(itemId, checked, notes = "") {
    const st = getChecklist();
    st[itemId] = { checked: !!checked, notes, updated_at: new Date().toISOString() };
    localStorage.setItem(LS_CHECKLIST, JSON.stringify(st));
    return st;
  }

  async function saveAttempt(record) {
    const db = await openDB();
    const item = {
      created_at: new Date().toISOString(),
      ...record,
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATTEMPTS, "readwrite");
      const store = tx.objectStore(STORE_ATTEMPTS);
      const req = store.add(item);
      req.onsuccess = () => resolve({ ...item, id: req.result });
      req.onerror = () => reject(req.error);
    });
  }

  async function updateAttempt(attempt) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATTEMPTS, "readwrite");
      const store = tx.objectStore(STORE_ATTEMPTS);
      const req = store.put(attempt);
      req.onsuccess = () => resolve(attempt);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAttempt(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATTEMPTS, "readonly");
      const req = tx.objectStore(STORE_ATTEMPTS).get(Number(id));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function listAttempts(limit = 100) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ATTEMPTS, "readonly");
      const req = tx.objectStore(STORE_ATTEMPTS).getAll();
      req.onsuccess = () => {
        const all = (req.result || []).sort((a, b) => b.id - a.id);
        resolve(limit > 0 ? all.slice(0, limit) : all);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getProgressSummary() {
    const attempts = await listAttempts(0);
    if (!attempts.length) {
      return {
        total_attempts: 0,
        average_score: 0,
        completion_rate: 0,
        total_practice_minutes: 0,
        olq_averages: Object.fromEntries(OLQ_CODES.map((c) => [c, 0])),
        factor_averages: Object.fromEntries(Object.keys(OLQ_FACTORS).map((f) => [f, 0])),
        by_test_type: {},
        weakest_olqs: [],
        strongest_olqs: [],
        trend: [],
        readiness_judgment: {
          status: "Baseline Pending",
          summary: "Complete at least 1 timed drill (PPDT, TAT, WAT, SRT, or OIR) to generate your OLQ baseline and SSB readiness judgment.",
          recommended_next_drill: "PPDT or WAT 60-Word Drill",
        },
      };
    }

    const total = attempts.length;
    const avgScore = Number((attempts.reduce((s, a) => s + Number(a.overall_score || 0), 0) / total).toFixed(2));
    const totalSec = attempts.reduce((s, a) => s + Math.max(0, Number(a.duration_actual_sec || 0)), 0);

    const compRatios = attempts
      .filter((a) => a.total_items > 0)
      .map((a) => Math.min(1, Number(a.attempted_items || 0) / Number(a.total_items || 1)));
    const avgComp = compRatios.length
      ? Number(((compRatios.reduce((s, x) => s + x, 0) / compRatios.length) * 100).toFixed(1))
      : 0;

    const olqSums = Object.fromEntries(OLQ_CODES.map((c) => [c, 0]));
    const olqCounts = Object.fromEntries(OLQ_CODES.map((c) => [c, 0]));
    const byType = {};

    for (const a of attempts) {
      const tt = a.test_type;
      if (!byType[tt]) byType[tt] = { count: 0, scores: [], completion_pcts: [] };
      byType[tt].count += 1;
      byType[tt].scores.push(Number(a.overall_score || 0));
      if (a.total_items > 0) {
        byType[tt].completion_pcts.push(Math.min(100, (a.attempted_items / a.total_items) * 100));
      }
      for (const [code, val] of Object.entries(a.olq_scores || {})) {
        if (code in olqSums && typeof val === "number" && val > 0) {
          olqSums[code] += val;
          olqCounts[code] += 1;
        }
      }
    }

    const olqAverages = Object.fromEntries(
      OLQ_CODES.map((c) => [c, olqCounts[c] > 0 ? Number((olqSums[c] / olqCounts[c]).toFixed(2)) : 0])
    );

    const factorAverages = {};
    for (const [fname, codes] of Object.entries(OLQ_FACTORS)) {
      const vals = codes.map((c) => olqAverages[c]).filter((v) => v > 0);
      factorAverages[fname] = vals.length ? Number((vals.reduce((s, x) => s + x, 0) / vals.length).toFixed(2)) : 0;
    }

    const byTypeSummary = {};
    for (const [tt, b] of Object.entries(byType)) {
      const sc = b.scores;
      byTypeSummary[tt] = {
        count: b.count,
        avg_score: Number((sc.reduce((s, x) => s + x, 0) / sc.length).toFixed(2)),
        latest_score: Number(sc[0].toFixed(2)),
        best_score: Number(Math.max(...sc).toFixed(2)),
        avg_completion_pct: b.completion_pcts.length
          ? Number((b.completion_pcts.reduce((s, x) => s + x, 0) / b.completion_pcts.length).toFixed(1))
          : 0,
      };
    }

    const scored = OLQ_CODES.map((c) => [c, olqAverages[c]]).filter(([, v]) => v > 0).sort((a, b) => a[1] - b[1]);
    const weakest = scored.slice(0, 4).map(([code, score]) => ({ code, score }));
    const strongest = [...scored].reverse().slice(0, 4).map(([code, score]) => ({ code, score }));

    const trend = [...attempts.slice(0, 20)].reverse().map((a) => ({
      id: a.id,
      date: (a.created_at || "").slice(0, 10),
      test_type: a.test_type,
      score: a.overall_score,
      verdict: a.verdict,
    }));

    const testsCovered = Object.keys(byTypeSummary).length;
    let status, summary;
    if (avgScore >= 7.5 && avgComp >= 85 && testsCovered >= 3) {
      status = "Strong Recommendation Trajectory";
      summary = `Averaging ${avgScore}/10 across ${total} sessions (${testsCovered} test modules) with ${avgComp}% speed completion. Maintain consistency across Manasa-Vacha-Karmana.`;
    } else if (avgScore >= 6.0 && avgComp >= 70) {
      status = "Borderline / Developing — Sharpen Weak OLQs";
      summary = `Averaging ${avgScore}/10 (${avgComp}% completion). Solid foundation, but assessors will probe consistency and speed under full 60-item pressure.`;
    } else {
      status = "Foundation Building — High-Focus Drills Needed";
      summary = `Averaging ${avgScore}/10 (${avgComp}% completion). Focus on completing 100% of WAT/SRT items within time and structuring TAT/PPDT stories with clear Past-Present-Future action.`;
    }

    const missing = ["PPDT", "OIR", "TAT", "WAT", "SRT", "SDT", "LECTURETTE"].filter((t) => !(t in byTypeSummary));
    const nextDrill = missing.length
      ? `Attempt ${missing[0]} to broaden your 5-day SSB coverage`
      : weakest.length
      ? `Target OLQ ${weakest[0].code} (${weakest[0].score}/10) with a timed SRT/TAT paper drill`
      : "Run a full Day-2 Psychology timed sequence (TAT -> WAT -> SRT -> SDT)";

    return {
      total_attempts: total,
      average_score: avgScore,
      completion_rate: avgComp,
      total_practice_minutes: Math.round(totalSec / 60),
      olq_averages: olqAverages,
      factor_averages: factorAverages,
      by_test_type: byTypeSummary,
      weakest_olqs: weakest,
      strongest_olqs: strongest,
      trend,
      readiness_judgment: { status, summary, recommended_next_drill: nextDrill },
    };
  }

  const PROMPT_EXTRACTORS = {
    SRT: (pp) => (pp.situations || []).map((s, i) => `${i + 1}. ${typeof s === "string" ? s : (s?.text || s?.situation || "")}`),
    WAT: (pp) => (pp.words || []).map((w, i) => `${i + 1}. ${typeof w === "string" ? w : (w?.word || "")}`),
    TAT: (pp) => (pp.slides || []).map((sl, i) => `${i + 1}. ${sl}`),
    PPDT: (pp, att) => [
      `Picture: ${pp.title || att.deck_name || ""}`,
      pp.ppdt_box?.characters ? `Box Characters: ${pp.ppdt_box.characters}` : "",
      pp.ppdt_box?.action ? `Box Action: ${pp.ppdt_box.action}` : "",
    ].filter(Boolean),
    GPE: (pp) => [pp.title ? `Scenario: ${pp.title}` : "", pp.brief || ""].filter(Boolean),
    GD: (pp) => [pp.category ? `Category: ${pp.category}` : "", pp.topic ? `Topic: ${pp.topic}` : ""].filter(Boolean),
    LECTURETTE: (pp) => [pp.topic ? `Topic: ${pp.topic}` : ""].filter(Boolean),
    PI: (pp) => [pp.question ? `Interview Question: ${pp.question}` : ""].filter(Boolean),
    SDT: (pp) => ((pp.perspectives || []).length ? [`Perspectives: ${pp.perspectives.join(", ")}`] : []),
    OIR: (pp) => (pp.questions || []).map((q) => `Q${q.num}. ${q.prompt || ""}`),
  };

  /** Extracts numbered prompt/question lines stored on a saved attempt's prompt_payload. */
  function extractPromptLines(att) {
    const pp = att?.prompt_payload || {};
    const fn = PROMPT_EXTRACTORS[String(att?.test_type || "").toUpperCase()];
    return fn ? fn(pp, att) : [];
  }

  async function exportProgressMarkdown(attemptId = null) {
    const cfg = loadConfig();
    const piq = getPIQ();
    if (attemptId) {
      const att = await getAttempt(attemptId);
      if (!att) return "Attempt not found.";
      const ev = att.evaluation || {};
      const promptLines = extractPromptLines(att);
      const submittedBody = String(att.submitted_text || "").trim()
        || ((att.uploaded_images || []).length
          ? `(${att.uploaded_images.length} handwritten sheet photo(s) evaluated directly via multimodal vision; no OCR text typed)`
          : "(No typed text recorded)");
      const lines = [
        `# SSB ${att.test_type} Attempt #${att.id} — ${att.deck_name || att.deck_id}`,
        `- **Candidate:** ${cfg.candidate_name} | **Entry:** ${cfg.entry} | **Board:** ${cfg.board}`,
        `- **Date:** ${(att.created_at || "").slice(0, 19).replace("T", " ")} | **Mode:** ${att.mode} | **Engine:** ${att.evaluator_engine}`,
        `- **Score:** ${att.overall_score}/10 | **Verdict:** ${att.verdict}`,
        `- **Completion:** ${att.attempted_items}/${att.total_items} items | **Time:** ${att.duration_actual_sec}s (planned ${att.duration_planned_sec}s)`,
        "",
        "## 15 OLQ Scores (This Attempt)",
        Object.entries(att.olq_scores || {}).map(([k, v]) => `${k}: ${v}`).join(", "),
        "",
        "## Observed Strengths",
        ...(ev.strengths || []).map((s) => `- ${s}`),
        "",
        "## Areas to Improve / Red Flags",
        ...(ev.areas_to_improve || []).map((s) => `- ${s}`),
      ];
      if (promptLines.length) {
        lines.push("", `## Questions / Test Prompts Asked (${promptLines.length})`, ...promptLines);
      }
      lines.push(
        "",
        "## Candidate Response (Submitted / OCR Text)",
        "```text",
        submittedBody.slice(0, 4000),
        "```"
      );
      const fb = ev.item_feedback || [];
      if (fb.length) {
        lines.push("", "## Item-by-Item Feedback");
        for (const it of fb.slice(0, 60)) {
          lines.push(`- **${it.item}** [${it.status}]: Wrote: _${it.user_response}_ | Model: _${it.expected}_ (${it.note})`);
        }
      }
      lines.push("", "---", "Please review my SSB response above as a DIPR Psychologist/GTO/IO, point out subtle OLQ gaps, and show me how to rewrite weak items.");
      return lines.join("\n");
    }

    const summary = await getProgressSummary();
    const attempts = await listAttempts(15);
    const j = summary.readiness_judgment || {};
    const lines = [
      "# SSB Command Prep — Candidate Progress Dossier",
      `- **Candidate:** ${cfg.candidate_name} | **Entry:** ${cfg.entry} | **Board:** ${cfg.board}`,
      `- **Total Timed Runs:** ${summary.total_attempts} (${summary.total_practice_minutes} mins total)`,
      `- **Mean Assessor Score:** ${summary.average_score}/10 | **Avg Speed Completion:** ${summary.completion_rate}%`,
      `- **Readiness Verdict:** ${j.status} — ${j.summary}`,
      `- **Recommended Next Drill:** ${j.recommended_next_drill}`,
      "",
      "## Factor I–IV Averages",
      ...Object.entries(summary.factor_averages || {}).map(([fn, fv]) => `- **${fn}:** ${fv}/10`),
      "",
      "## 15 Officer-Like Qualities (OLQs)",
      Object.entries(summary.olq_averages || {}).map(([k, v]) => `${k}: ${v}`).join(", "),
      "",
      "## Module-by-Module Performance",
      ...Object.entries(summary.by_test_type || {}).map(
        ([tt, d]) => `- **${tt}:** ${d.count} runs | Avg ${d.avg_score}/10 | Best ${d.best_score}/10 | Latest ${d.latest_score}/10 | Speed Completion ${d.avg_completion_pct}%`
      ),
    ];
    if (attempts.length) {
      lines.push("", "## Recent Sessions & Key Feedback");
      for (const a of attempts.slice(0, 8)) {
        const ev = a.evaluation || {};
        const imp = (ev.areas_to_improve || []).slice(0, 2).join("; ");
        lines.push(`- **#${a.id} ${a.test_type} (${a.deck_name || a.deck_id})** [${(a.created_at || "").slice(0, 10)}]: **${a.overall_score}/10** (${a.attempted_items}/${a.total_items}) — _${a.verdict}_. Improve: ${imp || "N/A"}`);
      }
    }
    if (piq.grad_stream || piq.hobbies) {
      lines.push("", "## PIQ Snapshot", `- Stream: ${piq.grad_stream} (${piq.grad_pct}) | Hobbies: ${piq.hobbies} | Weaknesses: ${piq.weaknesses}`);
    }
    const targetDesc = cfg.entry ? `upcoming ${cfg.entry} SSB` : "upcoming SSB";
    lines.push("", "---", `Based on this progress report, analyze my weakest OLQs, spot Manasa-Vacha-Karmana gaps, and give me a targeted training plan for my ${targetDesc}.`);
    return lines.join("\n");
  }

  async function exportAllBackup() {
    const attempts = await listAttempts(0);
    return JSON.stringify({
      exported_at: new Date().toISOString(),
      config: { ...loadConfig(), gemini_api_key: "" }, // do not leak secret key in shared JSON backups
      piq: getPIQ(),
      checklist: getChecklist(),
      callup: getCallup(),
      attempts,
    }, null, 2);
  }

  async function importAllBackup(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    if (parsed.piq) savePIQ(parsed.piq);
    if (parsed.checklist) localStorage.setItem(LS_CHECKLIST, JSON.stringify(parsed.checklist));
    if (parsed.callup) saveCallup(parsed.callup);
    if (parsed.config) {
      const cur = loadConfig();
      saveConfig({ ...parsed.config, gemini_api_key: cur.gemini_api_key });
    }
    if (Array.isArray(parsed.attempts)) {
      const db = await openDB();
      const tx = db.transaction(STORE_ATTEMPTS, "readwrite");
      const store = tx.objectStore(STORE_ATTEMPTS);
      for (const a of parsed.attempts) {
        const copy = { ...a };
        delete copy.id;
        store.add(copy);
      }
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    }
  }

  async function saveDraft(draft) {
    const db = await openDB();
    const record = { ...draft, key: "pending_submission", updated_at: new Date().toISOString() };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      const req = tx.objectStore(STORE_DRAFTS).put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error);
    });
  }

  async function getDraft() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readonly");
      const req = tx.objectStore(STORE_DRAFTS).get("pending_submission");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function clearDraft() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      const req = tx.objectStore(STORE_DRAFTS).delete("pending_submission");
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  function normWordKey(w) {
    return String(w || "").trim().replace(/^\d+[.)\-\s]+/, "").toUpperCase();
  }

  function normTextKey(t) {
    return String(t || "").trim().replace(/^\d+[.)\-\s]+/, "").replace(/\s+/g, " ").toLowerCase();
  }

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function oirQuestionKey(q) {
    const base = normTextKey(q?.prompt || "");
    if (!base) return "";
    if (q?.image) return `${base}::img::${String(q.image).trim().toLowerCase()}`;
    if (q?.svg) {
      const s = normTextKey(q.svg);
      return `${base}::svg::${s.length}:${hashStr(s)}`;
    }
    return base;
  }

  function setUnseenReset(testType) {
    const cfg = loadConfig();
    const cutoffs = { ...(cfg.unseen_cutoffs || {}), [testType]: new Date().toISOString() };
    return saveConfig({ unseen_cutoffs: cutoffs });
  }

  function clearUnseenReset(testType) {
    const cfg = loadConfig();
    const cutoffs = { ...(cfg.unseen_cutoffs || {}) };
    if (testType) delete cutoffs[testType];
    else Object.keys(cutoffs).forEach((k) => delete cutoffs[k]);
    return saveConfig({ unseen_cutoffs: cutoffs });
  }

  /**
   * Retroactively extracts previously answered / seen items across all historical IndexedDB attempts
   * (compatible with both old and new attempt records).
   */
  function extractSeenHistory(attempts, materials = null) {
    const cfg = loadConfig();
    const cutoffs = cfg.unseen_cutoffs || {};
    const out = {
      ppdtIds: new Set(),
      tatIds: new Set(),
      watWords: new Set(),
      srtTexts: new Set(),
      oirDeckBest: new Map(),
      oirQuestions: new Set(),
      gpeIds: new Set(),
      gdTopics: new Set(),
      lecturetteTopics: new Set(),
      piKeys: new Set(),
      sdtAttempts: [],
    };

    const tatFileToId = new Map((materials?.tat || []).map((t) => [String(t.filename || "").toLowerCase(), Number(t.id)]));
    const ppdtFileToId = new Map((materials?.ppdt || []).map((p) => [String(p.filename || "").toLowerCase(), Number(p.id)]));

    for (const a of (attempts || [])) {
      const tt = a.test_type;
      const cutoff = cutoffs[tt];
      if (cutoff && a.created_at && a.created_at <= cutoff) continue;

      const pp = a.prompt_payload || {};
      const ev = a.evaluation || {};
      const feedback = Array.isArray(ev.item_feedback) ? ev.item_feedback : [];
      const isUnparsedPhotoFallback =
        a.mode === "paper-photo" &&
        /local/i.test(a.evaluator_engine || ev.evaluator_engine || "") &&
        Number(a.attempted_items || 0) === 0;

      if (tt === "PPDT") {
        const mDeck = String(a.deck_id || "").match(/ppdt_(\d+)/i);
        if (mDeck) out.ppdtIds.add(Number(mDeck[1]));
        const mName = String(a.deck_name || "").match(/#(\d+)/);
        if (mName) out.ppdtIds.add(Number(mName[1]));
        const imgBase = String(pp.image_path || "").split("/").pop().toLowerCase();
        if (imgBase && ppdtFileToId.has(imgBase)) out.ppdtIds.add(ppdtFileToId.get(imgBase));
      } else if (tt === "TAT") {
        for (const s of (pp.slides || [])) {
          const m = String(s).match(/TAT\s*#?(\d+)/i);
          if (m) out.tatIds.add(Number(m[1]));
        }
        for (const sp of (pp.slide_images || [])) {
          const base = String(sp || "").split("/").pop().toLowerCase();
          if (tatFileToId.has(base)) out.tatIds.add(tatFileToId.get(base));
          const m = base.match(/(\d+)/);
          if (m && !tatFileToId.size) out.tatIds.add(Number(m[1]));
        }
        if (pp.image_path) {
          const base = String(pp.image_path).split("/").pop().toLowerCase();
          if (tatFileToId.has(base)) out.tatIds.add(tatFileToId.get(base));
        }
        const mName = String(a.deck_name || "").match(/TAT\s*(?:Picture\s*)?#(\d+)/i);
        if (mName) out.tatIds.add(Number(mName[1]));
      } else if (tt === "WAT") {
        const words = Array.isArray(pp.words) ? pp.words : [];
        if (isUnparsedPhotoFallback || (!feedback.length && Number(a.attempted_items || 0) >= words.length && words.length)) {
          words.forEach((w) => { const k = normWordKey(w); if (k) out.watWords.add(k); });
        } else if (feedback.length) {
          feedback.forEach((it, idx) => {
            if (String(it.status || "").toLowerCase() === "skipped") return;
            const mNum = String(it.item || "").match(/^(?:Word\s*#?|#)?(\d+)(?:[.)\-\s:]|$)/i);
            const wordFromList = mNum ? words[Number(mNum[1]) - 1] : words[idx];
            const k1 = normWordKey(wordFromList);
            const k2 = normWordKey(it.item);
            if (k1) out.watWords.add(k1);
            if (k2) out.watWords.add(k2);
          });
        } else {
          // Typed fallback without item_feedback: parse numbered lines if present
          const lines = String(a.submitted_text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          lines.forEach((line, idx) => {
            const mNum = line.match(/^(\d+)[.)\s]/);
            const w = mNum ? words[Number(mNum[1]) - 1] : words[idx];
            const k = normWordKey(w);
            if (k) out.watWords.add(k);
          });
        }
      } else if (tt === "SRT") {
        const sits = Array.isArray(pp.situations) ? pp.situations : [];
        const sitTextAt = (i) => {
          const s = sits[i];
          return typeof s === "object" ? s.text : String(s || "");
        };
        if (isUnparsedPhotoFallback || (!feedback.length && Number(a.attempted_items || 0) >= sits.length && sits.length)) {
          sits.forEach((_, idx) => { const k = normTextKey(sitTextAt(idx)); if (k) out.srtTexts.add(k); });
        } else if (feedback.length) {
          feedback.forEach((it, idx) => {
            if (String(it.status || "").toLowerCase() === "skipped") return;
            const mNum = String(it.item || "").match(/^(?:Situation|SRT|Q)?\s*#?(\d+)(?:[.)\-\s:]|$)/i);
            const sitIdx = mNum ? Number(mNum[1]) - 1 : idx;
            const raw = sitTextAt(sitIdx);
            const k1 = normTextKey(raw);
            const k2 = normTextKey(it.item);
            if (k1) out.srtTexts.add(k1);
            else if (k2) out.srtTexts.add(k2);
          });
        } else {
          const lines = String(a.submitted_text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          lines.forEach((line, idx) => {
            const mNum = line.match(/^(\d+)[.)\s]/);
            const raw = sitTextAt(mNum ? Number(mNum[1]) - 1 : idx);
            const k = normTextKey(raw);
            if (k) out.srtTexts.add(k);
          });
        }
      } else if (tt === "OIR") {
        const dId = String(a.deck_id || "");
        if (dId && !dId.startsWith("oir_unseen_mix") && !dId.startsWith("oir_full_mock")) {
          const prev = out.oirDeckBest.get(dId);
          const sc = Number(a.overall_score || 0);
          if (prev === undefined || sc > prev) out.oirDeckBest.set(dId, sc);
        }
        let ansMap = {};
        try { ansMap = JSON.parse(a.submitted_text || "{}"); } catch (_) {}
        const qs = Array.isArray(pp.questions) ? pp.questions : [];
        qs.forEach((q, idx) => {
          const answeredInMap = Boolean(String(ansMap[q.num] ?? ansMap[String(q.num)] ?? "").trim());
          const fb = feedback[idx];
          const answeredInFb = fb ? String(fb.status || "").toLowerCase() !== "skipped" : false;
          if (answeredInMap || answeredInFb || Number(a.attempted_items || 0) >= qs.length) {
            const k = oirQuestionKey(q);
            if (k) out.oirQuestions.add(k);
          }
        });
      } else if (tt === "GPE") {
        if (a.deck_id) out.gpeIds.add(String(a.deck_id));
        if (pp.title || a.deck_name) out.gpeIds.add(normTextKey(pp.title || a.deck_name));
      } else if (tt === "GD") {
        if (pp.topic || a.deck_name) out.gdTopics.add(normTextKey(pp.topic || a.deck_name));
      } else if (tt === "LECTURETTE") {
        if (pp.topic || a.deck_name) out.lecturetteTopics.add(normTextKey(pp.topic || a.deck_name));
      } else if (tt === "PI") {
        if (a.deck_id) out.piKeys.add(String(a.deck_id));
        if (pp.question) out.piKeys.add(normTextKey(pp.question));
      } else if (tt === "SDT") {
        out.sdtAttempts.push({ id: a.id, score: Number(a.overall_score || 0), created_at: a.created_at });
      }
    }

    return out;
  }

  return {
    OLQ_CODES,
    loadConfig,
    saveConfig,
    getPIQ,
    savePIQ,
    getChecklist,
    setChecklistItem,
    getCallup,
    saveCallup,
    clearCallup,
    saveAttempt,
    updateAttempt,
    getAttempt,
    listAttempts,
    saveDraft,
    getDraft,
    clearDraft,
    normWordKey,
    normTextKey,
    oirQuestionKey,
    setUnseenReset,
    clearUnseenReset,
    extractSeenHistory,
    getProgressSummary,
    extractPromptLines,
    exportProgressMarkdown,
    exportAllBackup,
    importAllBackup,
  };
})();
