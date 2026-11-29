/* Browser OCR (Tesseract.js) + Isolated Gemini Multimodal Client + Local DIPR SSB Rubric Engine */

const SSBEvaluator = (() => {
  const OLQ_CODES = SSBStorage.OLQ_CODES;

  const ACTION_VERBS = new Set([
    "organized", "planned", "coordinated", "led", "initiated", "helped", "rescued",
    "informed", "arranged", "mobilized", "persuaded", "resolved", "guided", "trained",
    "executed", "completed", "assisted", "convinced", "motivated", "managed", "built",
    "designed", "prepared", "discussed", "delegated", "checked", "secured", "rushed",
    "applied", "ensured", "achieved", "overcame", "encouraged", "volunteered", "inspected",
  ]);
  const PLANNING_WORDS = new Set([
    "plan", "planned", "schedule", "team", "divide", "divided", "allocate", "priority",
    "prioritized", "step", "strategy", "method", "survey", "budget", "resource", "timeline",
    "route", "system", "organize", "organized", "delegated", "briefed",
  ]);
  const SOCIAL_WORDS = new Set([
    "friends", "villagers", "team", "group", "community", "parents", "colleagues",
    "neighbors", "neighbours", "together", "cooperation", "cooperated", "counselled",
    "supported", "united", "consensus", "committee", "students", "juniors", "seniors",
  ]);
  const COURAGE_WORDS = new Set([
    "calm", "bravely", "courage", "bold", "immediately", "quick", "quickly", "first aid",
    "hospital", "police", "fire", "rescue", "saved", "evacuated", "alerted", "confronted",
    "determined", "persevered", "persistent", "steady", "decisive",
  ]);
  const NEGATIVE_RED_FLAGS = new Set([
    "failed", "failure", "helpless", "hopeless", "impossible", "died", "suicide", "depressed",
    "afraid", "scared", "panic", "panicked", "ran away", "fled", "ignored", "useless",
    "worthless", "hate", "hated", "crying", "cried", "despair", "quarrel", "revenge",
    "cheat", "bribe", "escaped", "alone", "nobody", "never", "cannot", "can't",
  ]);
  const CLICHE_WEAKNESSES = ["perfectionist", "workaholic", "too honest", "trust everyone", "no weakness"];

  const clamp = (v, lo = 1.0, hi = 10.0) => Number(Math.max(lo, Math.min(hi, v)).toFixed(1));
  const tokenize = (t) => (t.toLowerCase().match(/[a-z']+/g) || []);

  function guessVerdict(score) {
    if (score >= 8.0) return "Recommended Standard — Strong OLQ Projection";
    if (score >= 6.8) return "Above Average — Minor Sharpening Needed";
    if (score >= 5.5) return "Borderline — Clarify Structure & Action";
    return "Below Standard — High-Priority Improvement Needed";
  }

  function buildOLQMap(base, deltas = {}) {
    const out = {};
    for (const c of OLQ_CODES) out[c] = clamp(base + (deltas[c] || 0));
    return out;
  }

  function parseNumberedLines(text) {
    return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((ln) => {
      const m = ln.match(/^(\d{1,3})\s*[\.\)\:\-]\s*(.+)$/);
      return m ? [Number(m[1]), m[2].trim()] : [null, ln];
    });
  }

  async function preprocessForOCR(dataUrl) {
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = dataUrl;
      });
      const scale = Math.min(2.0, Math.max(1.0, 1800 / Math.max(img.width, img.height)));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      const id = ctx.getImageData(0, 0, w, h);
      const d = id.data;
      // Convert to high-contrast grayscale to strip warm paper tint & desk shadows
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const boosted = Math.min(255, Math.max(0, (lum - 128) * 1.65 + 128));
        d[i] = d[i + 1] = d[i + 2] = boosted;
      }
      ctx.putImageData(id, 0, 0);
      return canvas.toDataURL("image/png");
    } catch (_) {
      return dataUrl;
    }
  }

  async function runTesseractOCR(imageDataUrls, onProgress) {
    if (!window.Tesseract) {
      throw new Error("Tesseract.js failed to load from CDN. Check internet connection or type/dictate text manually.");
    }
    const texts = [];
    let confSum = 0;
    let confCount = 0;

    for (let i = 0; i < imageDataUrls.length; i++) {
      if (onProgress) onProgress(`Preprocessing sheet ${i + 1}/${imageDataUrls.length}...`);
      const prepped = await preprocessForOCR(imageDataUrls[i]);
      const res = await window.Tesseract.recognize(prepped, "eng", {
        logger: (m) => {
          if (onProgress && m.status === "recognizing text") {
            onProgress(`Sheet ${i + 1}/${imageDataUrls.length}: ${Math.round((m.progress || 0) * 100)}%`);
          }
        },
      });
      const txt = (res?.data?.text || "").trim();
      const conf = Number(res?.data?.confidence || 0) / 100;
      if (txt) {
        texts.push(txt);
        confSum += conf;
        confCount += 1;
      }
    }
    return {
      ocr_text: texts.join("\n\n---\n\n"),
      ocr_confidence: confCount ? Number((confSum / confCount).toFixed(3)) : 0,
    };
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 25000, externalSignal = null) {
    const ctrl = new AbortController();
    let timedOut = false;
    let userAborted = false;
    const onExternalAbort = () => {
      userAborted = true;
      ctrl.abort();
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        const e = new Error("Evaluation stopped by user.");
        e.name = "AbortError";
        e.userAborted = true;
        throw e;
      }
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
    try {
      return await fetch(url, { ...options, signal: ctrl.signal });
    } catch (err) {
      if (err?.name === "AbortError" || timedOut || userAborted) {
        const msg = userAborted
          ? "Evaluation stopped by user."
          : `Request timed out after ${Math.round(timeoutMs / 1000)}s`;
        const e = new Error(msg);
        e.name = "AbortError";
        e.timedOut = timedOut;
        e.userAborted = userAborted;
        throw e;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }

  async function fetchAssetBase64(url, signal = null) {
    const resp = await fetchWithTimeout(url, {}, 8000, signal);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const mime = blob.type || "image/jpeg";
    const dataUrl = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.readAsDataURL(blob);
    });
    const b64 = String(dataUrl).split(",")[1] || "";
    return { mime_type: mime, data: b64 };
  }

  async function runGeminiJsonWithFailover({ parts, api_key, model, hasImages = false, taskLabel = "Evaluating with Gemini AI", onStatus = null, signal = null }) {
    const PER_MODEL_TIMEOUT_MS = hasImages ? 75000 : 45000;
    const DISCOVER_TIMEOUT_MS = 8000;
    const TOTAL_BUDGET_MS = 120000;
    const MAX_MODEL_ATTEMPTS = 4;
    const perModelLimitSec = Math.round(PER_MODEL_TIMEOUT_MS / 1000);
    const notify = (title, detail = "", maxSec = perModelLimitSec) => {
      try {
        if (typeof onStatus === "function") onStatus({ title, detail, maxSec });
      } catch (_) {}
    };

    let lastSwitchReason = "";
    async function invokeModel(targetModel, attemptIdx) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(api_key)}`;
      const detail = lastSwitchReason
        ? `Model: ${targetModel} • ${lastSwitchReason}`
        : `Model: ${targetModel} • Auto-failover enabled`;
      notify(`${taskLabel} (Attempt ${attemptIdx}/${MAX_MODEL_ATTEMPTS})`, detail, perModelLimitSec);
      try {
        const resp = await fetchWithTimeout(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        }, PER_MODEL_TIMEOUT_MS, signal);
        if (!resp.ok) {
          const errTxt = await resp.text();
          return { ok: false, status: resp.status, errTxt };
        }
        const raw = await resp.json();
        let textOut = raw?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        textOut = textOut.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();
        const parsed = JSON.parse(textOut);
        parsed.evaluator_engine = `gemini-multimodal (${targetModel})`;
        return { ok: true, parsed };
      } catch (err) {
        return {
          ok: false,
          status: err?.timedOut ? 408 : 0,
          errTxt: err?.message || "Network error",
          userAborted: Boolean(err?.userAborted),
          timedOut: Boolean(err?.timedOut),
        };
      }
    }

    async function discoverFallbackModels() {
      try {
        const r = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(api_key)}`,
          {},
          DISCOVER_TIMEOUT_MS,
          signal
        );
        if (!r.ok) return [];
        const d = await r.json();
        return (d.models || [])
          .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/i.test(m.name))
          .map((m) => m.name.replace(/^models\//, ""))
          .filter((m) => !/^gemini-(1|2\.0)\./i.test(m) && !/embedding|tts|image|robotics/i.test(m));
      } catch (_) {
        return [];
      }
    }

    try {
      const tried = new Set();
      const currentModel = model || "gemini-3.8-flash";
      const candidates = [currentModel, "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3-flash-preview", "gemini-flash-latest"];
      let discovered = false;
      let lastErr = "";
      let attemptCount = 0;
      const startedAt = Date.now();

      for (let step = 0; step < candidates.length; step++) {
        if (signal?.aborted) {
          return { parsed: null, error: "Request stopped by user.", userAborted: true };
        }
        if (attemptCount >= MAX_MODEL_ATTEMPTS || (Date.now() - startedAt) >= TOTAL_BUDGET_MS) {
          lastErr = lastErr || `Gemini AI failover budget (${Math.round(TOTAL_BUDGET_MS / 1000)}s / ${MAX_MODEL_ATTEMPTS} models) exhausted.`;
          break;
        }
        const m = candidates[step];
        if (!m || tried.has(m)) continue;
        tried.add(m);
        attemptCount += 1;

        const res = await invokeModel(m, attemptCount);
        if (res.userAborted) {
          return { parsed: null, error: "Request stopped by user.", userAborted: true };
        }
        if (res.ok) {
          if (m !== model && lastErr.includes("HTTP 404")) {
            SSBStorage.saveConfig({ gemini_model: m });
          }
          return { parsed: res.parsed, error: null };
        }
        lastErr = res.timedOut
          ? `Gemini timeout after ${perModelLimitSec}s (${m})`
          : `Gemini HTTP ${res.status || "ERR"} (${m}): ${String(res.errTxt || "").slice(0, 220)}`;

        if (res.status === 404) {
          const hint = String(res.errTxt || "").match(/use\s+models\/([a-zA-Z0-9._-]+)/i);
          if (hint && hint[1] && !tried.has(hint[1])) candidates.splice(step + 1, 0, hint[1]);
          lastSwitchReason = `${m} returned 404`;
          notify("Switching Gemini model...", `${m} unavailable (404)`, perModelLimitSec);
          continue;
        }
        if (res.status === 503 || res.status === 429 || res.status === 408 || res.status === 0) {
          const reason = res.timedOut ? "timed out" : `HTTP ${res.status || "ERR"}`;
          lastSwitchReason = `Switched after ${reason} on ${m}`;
          if (!discovered && attemptCount < MAX_MODEL_ATTEMPTS) {
            discovered = true;
            notify("Failing over Gemini model...", `${m} returned ${reason} — scanning alternates`, perModelLimitSec);
            const live = await discoverFallbackModels();
            for (const lm of live) {
              if (!tried.has(lm) && !candidates.includes(lm) && /flash|hydrogen|lite|pro/i.test(lm)) {
                candidates.push(lm);
              }
            }
          } else if (attemptCount < MAX_MODEL_ATTEMPTS) {
            notify("Failing over Gemini model...", `${m} returned ${reason} — trying backup`, perModelLimitSec);
          }
          continue;
        }
        break;
      }
      return { parsed: null, error: lastErr || "Gemini AI unavailable." };
    } catch (err) {
      return { parsed: null, error: `Gemini request error: ${err.message}` };
    }
  }

  async function callGeminiMultimodal({ test_type, prompt_payload, submitted_text, uploaded_images, planned_sec, actual_sec, api_key, model, onStatus = null, signal = null }) {
    const hasImages = Boolean((uploaded_images || []).length || prompt_payload.slide_images?.length || prompt_payload.image_path);
    const parts = [];
    const stimPaths = prompt_payload.slide_images?.length
      ? prompt_payload.slide_images.slice(0, 11)
      : prompt_payload.image_path
      ? [prompt_payload.image_path]
      : [];

    for (let i = 0; i < stimPaths.length; i++) {
      if (signal?.aborted) return { parsed: null, error: "Evaluation stopped by user.", userAborted: true };
      const rel = String(stimPaths[i] || "").replace(/^\/+/, "");
      if (!rel) continue;
      const url = rel.startsWith("materials/") ? `/${rel}` : `/materials/${rel}`;
      try {
        const img = await fetchAssetBase64(url, signal);
        if (img && img.data) {
          parts.push({ text: `STIMULUS PICTURE #${i + 1} SHOWN TO CANDIDATE:` });
          parts.push({ inline_data: img });
        }
      } catch (err) {
        if (err?.userAborted) return { parsed: null, error: err.message, userAborted: true };
      }
    }

    for (const img of (uploaded_images || []).slice(0, 6)) {
      if (!img?.base64) continue;
      parts.push({ text: `CANDIDATE HANDWRITTEN PAPER SHEET (${img.name || "sheet"}):` });
      parts.push({ inline_data: { mime_type: img.mime_type || "image/jpeg", data: img.base64 } });
    }

    const piq = SSBStorage.getPIQ();
    const cfg = SSBStorage.loadConfig();
    const entryLabel = cfg.entry ? `${cfg.entry}${cfg.board ? ` (${cfg.board})` : ""}` : "Indian Armed Forces SSB";
    const systemPrompt = `You are a Senior DIPR-trained Indian Armed Forces SSB Psychologist / GTO / Interviewing Officer evaluating a candidate for ${entryLabel}.
Test Type: ${test_type}
Planned Time: ${planned_sec}s | Actual Time Used: ${actual_sec}s
Candidate PIQ Context (check Manasa-Vacha-Karmana consistency against this): ${JSON.stringify(piq).slice(0, 1500)}
Test Prompt Payload: ${JSON.stringify(prompt_payload).slice(0, 12000)}
Candidate Typed / OCR-Extracted Answer Text:
"""
${(submitted_text || "").slice(0, 15000)}
"""

Evaluate strictly on the 15 Officer-Like Qualities (OLQs):
Factor I: EI, RA, OA, PE
Factor II: SA, CO, SR
Factor III: IN, SC, SD, IG, LI
Factor IV: DE, CU, ST

Verify:
- For TAT/PPDT: Does the story genuinely fit the attached stimulus picture(s)? Is there a realistic Hero, Past-Present-Future structure, and non-cliché action?
- For WAT/SRT: Evaluate EVERY single numbered item from Test Prompt Payload in order (return one entry in item_feedback for each prompt using its full prompt text, marking unanswered/blank items as status "skipped" rather than omitting them), check for blanks, negative/preachy tone, unrealistic reactions, and provide crisp officer-like rewrites.
- For PI/SDT/GD/GPE: Check honesty, PIQ consistency, structured reasoning, and practical prioritization.

Return ONLY valid JSON matching this schema:
{
  "overall_score": <float 1.0 to 10.0>,
  "verdict": "<short judgment>",
  "attempted_items": <int>,
  "olq_scores": {"EI":0,"RA":0,"OA":0,"PE":0,"SA":0,"CO":0,"SR":0,"IN":0,"SC":0,"SD":0,"IG":0,"LI":0,"DE":0,"CU":0,"ST":0},
  "metrics": {"completion_pct": <float>, "positivity_and_maturity": "<Low/Moderate/High>", "psychological_consistency": "<notes>"},
  "strengths": ["<point 1>", "<point 2>"],
  "areas_to_improve": ["<gap 1>", "<gap 2>"],
  "item_feedback": [{"item":"", "user_response":"", "expected":"", "status":"strong|needs_work|skipped", "note":""}],
  "next_drill": "<recommendation>"
}`;
    parts.push({ text: systemPrompt });

    return runGeminiJsonWithFailover({
      parts, api_key, model, hasImages, taskLabel: "Evaluating with Gemini AI", onStatus, signal,
    });
  }

  /** Extracts structured SSB Call-Up Letter details & document checklist using the user's Gemini API key. */
  async function extractCallupWithGemini({ files = [], pasted_text = "", onStatus = null, signal = null }) {
    const cfg = SSBStorage.loadConfig();
    const apiKey = (cfg.gemini_api_key || "").trim();
    const model = cfg.gemini_model || "gemini-3.8-flash";
    if (!apiKey) {
      return { parsed: null, error: "Add your personal Gemini API key in Settings first to extract call-up letters." };
    }
    const parts = [];
    for (const f of (files || []).slice(0, 8)) {
      if (!f?.base64) continue;
      parts.push({ text: `SSB CALL-UP LETTER DOCUMENT FILE (${f.name || "call_letter"}):` });
      parts.push({ inline_data: { mime_type: f.mime_type || "application/pdf", data: f.base64 } });
    }
    if ((pasted_text || "").trim()) {
      parts.push({ text: `PASTED CALL-UP LETTER TEXT:\n"""\n${pasted_text.trim().slice(0, 25000)}\n"""` });
    }
    if (!parts.length) {
      return { parsed: null, error: "Please upload a PDF/image or paste your call-up letter text first." };
    }

    parts.push({
      text: `Extract structured joining details, official orders, cut-offs (if listed), and a practical document/kit checklist from this Services Selection Board (SSB) Call-Up Letter.
If any detail is not mentioned in the letter, set it to "" or [] rather than guessing.
Return ONLY valid JSON matching this schema:
{
  "entry": "<Entry / Course name & batch, e.g. CDS (IMA) / AFCAT / SSC (Tech)-68 / NDA>",
  "centre": "<Selection Centre & Board Name + City>",
  "reporting_time": "<Reporting date, time, railway station / MCO reporting point>",
  "batch_or_roll": "<Chest/Roll/Batch/Course number if present, else ''>",
  "key_orders": ["<Important instruction 1 (e.g. DigiLocker / original documents rule)>", "<Important instruction 2 (e.g. tattoo/bond/dress/travel rule)>"],
  "cutoffs": [{"stream": "<Branch/Wing/Stream if mentioned>", "cutoff": "<Percentage or cutoff>"}],
  "checklist": [
    {"id": "cu_1", "category": "Identity|Education|Certificates|Attestation|Kit|Travel", "item": "<Exact required document, certificate, form, or kit item>"}
  ]
}`
    });

    return runGeminiJsonWithFailover({
      parts,
      api_key: apiKey,
      model,
      hasImages: (files || []).length > 0,
      taskLabel: "Parsing Call-Up Letter with Gemini AI",
      onStatus,
      signal,
    });
  }

  function evaluateOIR(prompt_payload, answersMap, actual_sec) {
    const questions = prompt_payload.questions || [];
    const total = questions.length || 1;
    let correct = 0;
    let attempted = 0;
    const item_feedback = [];
    const topicStats = {};

    for (const q of questions) {
      const gold = String(q.answer ?? "").trim().toLowerCase();
      const rawAns = String(answersMap[q.num] ?? answersMap[String(q.num)] ?? "").trim().toLowerCase();
      const userAns = gold.length === 1 ? rawAns.replace(/^[(\["'\s]+|[)\]."'\s]+$/g, "") : rawAns;
      if (rawAns) attempted += 1;
      const isOk = Boolean(userAns) && userAns === gold;
      if (isOk) correct += 1;
      if (q._topic) {
        if (!topicStats[q._topic]) topicStats[q._topic] = { total: 0, correct: 0 };
        topicStats[q._topic].total += 1;
        if (isOk) topicStats[q._topic].correct += 1;
      }
      const hasOpts = Object.keys(q.options || {}).length > 0;
      const expectedStr = hasOpts
        ? `${gold}${q.options?.[gold] ? " — " + q.options[gold] : ""}`
        : `${gold}${q.solution ? ` (${q.solution})` : ""}`;
      item_feedback.push({
        item: `Q${q.num}${q._topic ? ` [${q._topic}]` : ""}: ${String(q.prompt || "").slice(0, 90)}`,
        user_response: userAns || "(Skipped)",
        expected: expectedStr,
        status: isOk ? "correct" : userAns ? "wrong" : "skipped",
        note: q.solution || "",
      });
    }

    const pct = (correct / total) * 100;
    let grade = "OIR 5 (High Elimination Risk)";
    if (pct >= 90) grade = "OIR 1 (Top Bracket)";
    else if (pct >= 78) grade = "OIR 2 (Safe Screening)";
    else if (pct >= 65) grade = "OIR 3 (Borderline — Depends on PPDT)";
    else if (pct >= 50) grade = "OIR 4 (Risk Zone)";

    const topicEntries = Object.entries(topicStats);
    const weakTopics = topicEntries
      .filter(([, st]) => (st.correct / st.total) < 0.7)
      .sort((a, b) => (a[1].correct / a[1].total) - (b[1].correct / b[1].total))
      .slice(0, 4)
      .map(([t, st]) => `${t} (${st.correct}/${st.total})`);
    const strongTopics = topicEntries
      .filter(([, st]) => (st.correct / st.total) >= 0.85)
      .slice(0, 4)
      .map(([t, st]) => `${t} (${st.correct}/${st.total})`);

    const score10 = clamp(pct / 10);
    const secPerQ = Number((actual_sec / total).toFixed(1));
    return {
      evaluator_engine: "oir-exact-grader",
      overall_score: score10,
      verdict: `${grade} (${correct}/${total} • ${pct.toFixed(1)}%)`,
      attempted_items: attempted,
      olq_scores: buildOLQMap(score10, {
        EI: pct >= 80 ? 0.4 : -0.3,
        RA: pct >= 80 ? 0.6 : -0.4,
        SD: secPerQ <= 35 ? 0.4 : -0.5,
      }),
      metrics: {
        accuracy_pct: Number(pct.toFixed(1)),
        correct,
        total,
        attempted,
        sec_per_question: secPerQ,
        oir_grade: grade,
        ...(topicEntries.length ? { topics_covered: topicEntries.length } : {}),
      },
      strengths: [
        `Achieved ${correct}/${total} (${pct.toFixed(1)}%) accuracy at ${secPerQ}s/question.`,
        attempted === total ? "Zero negative marking exploited well (100% attempted)." : `Attempted ${attempted}/${total} questions.`,
        ...(strongTopics.length ? [`Strongest topics: ${strongTopics.join(", ")}.`] : []),
      ],
      areas_to_improve: [
        attempted < total ? "Attempt 100% of questions (no negative marking in OIR — use the 3-Look strategy)." : "Maintain full attempt rate.",
        secPerQ > 32 ? "Target <25–30s per question to lock in OIR 1/2." : "Speed is within OIR 1/2 target window.",
        ...(weakTopics.length ? [`Drill weak topics: ${weakTopics.join(", ")}.`] : []),
      ],
      item_feedback: item_feedback.slice(0, 60),
      next_drill: pct < 85
        ? "Practice another OIR set using the 3-Look strategy (Easy -> Moderate -> Guess remaining)."
        : "Strong OIR score! Move to PPDT 30s perception + 4-min story drill.",
    };
  }

  function evaluateStoryLocal(test_type, prompt_payload, text, planned_sec, actual_sec) {
    const words = tokenize(text);
    const wc = words.length;
    const wset = new Set(words);
    const actionHits = [...wset].filter((w) => ACTION_VERBS.has(w));
    const planHits = [...wset].filter((w) => PLANNING_WORDS.has(w));
    const socialHits = [...wset].filter((w) => SOCIAL_WORDS.has(w));
    const courageHits = [...wset].filter((w) => COURAGE_WORDS.has(w));
    const negHits = [...wset].filter((w) => NEGATIVE_RED_FLAGS.has(w));

    const low = text.toLowerCase();
    const hasHero = /\b[A-Z][a-z]{2,15}\b/.test(text);
    const hasPast = ["was ", "were ", "had ", "noticed", "saw", "heard", "during", "while", "studying", "working"].some((k) => low.includes(k));
    const hasAction = actionHits.length >= 2;
    const hasOutcome = ["successfully", "finally", "eventually", "thanked", "appreciated", "recovered", "achieved", "won", "completed", "resolved", "saved", "promoted"].some((k) => low.includes(k));

    const box = prompt_payload.ppdt_box || {};
    const boxOk = test_type !== "PPDT" || (String(box.characters || "").trim() && String(box.action || "").trim());

    let score = 4.5;
    if (wc >= 80 && wc <= 155) score += 1.4;
    else if ((wc >= 55 && wc < 80) || (wc > 155 && wc <= 210)) score += 0.8;
    else if (wc < 35) score -= 1.5;

    if (hasHero) score += 0.5;
    if (hasPast) score += 0.5;
    if (hasAction) score += Math.min(1.4, actionHits.length * 0.3);
    if (planHits.length) score += Math.min(0.8, planHits.length * 0.25);
    if (socialHits.length) score += Math.min(0.6, socialHits.length * 0.25);
    if (hasOutcome) score += 0.8;
    if (negHits.length) score -= Math.min(2.0, negHits.length * 0.5);
    if (!boxOk) score -= 0.4;

    const slidesCount = Math.max(1, Number(prompt_payload.slide_count || 1));
    let attempted = wc >= 20 ? 1 : 0;
    if (slidesCount > 1) {
      const chunks = text.split(/(?:^|\n)(?:story\s*\d+|slide\s*\d+|#+\s*\d+|\d+[\.\)]\s*\n)/i).filter((c) => c.trim().length > 25);
      attempted = Math.max(1, Math.min(slidesCount, chunks.length || (wc > 20 ? 1 : 0)));
      if (attempted / slidesCount < 0.7) score -= 1.2;
    }

    score = clamp(score);
    const olq_scores = buildOLQMap(score, {
      EI: planHits.length ? 0.4 : -0.3,
      RA: hasPast && hasOutcome ? 0.3 : -0.4,
      OA: planHits.length >= 2 ? 0.6 : -0.2,
      PE: wc >= 80 && wc <= 150 ? 0.5 : -0.4,
      SA: socialHits.length ? 0.4 : -0.2,
      CO: socialHits.length ? 0.5 : -0.2,
      SR: actionHits.length ? 0.5 : -0.3,
      IN: actionHits.length >= 3 ? 0.6 : -0.3,
      SC: hasOutcome ? 0.4 : -0.2,
      SD: actual_sec <= planned_sec + 15 ? 0.4 : -0.4,
      LI: negHits.length >= 2 ? -0.6 : 0.3,
      DE: hasOutcome ? 0.4 : -0.2,
      CU: courageHits.length ? 0.5 : 0.0,
      ST: attempted === slidesCount ? 0.3 : -0.4,
    });

    const strengths = [];
    if (wc >= 80 && wc <= 155) strengths.push(`Ideal story length (${wc} words) for a 4-minute SSB writing window.`);
    if (hasHero) strengths.push("Clear central character/protagonist introduced.");
    if (actionHits.length) strengths.push(`Action-oriented vocabulary detected: ${actionHits.slice(0, 6).join(", ")}.`);
    if (planHits.length) strengths.push(`Planning & organising cues: ${planHits.slice(0, 5).join(", ")}.`);
    if (hasOutcome) strengths.push("Story reaches a constructive, optimistic resolution.");
    if (!strengths.length) strengths.push("Completed submission within test workflow.");

    const improve = [];
    if (wc < 75) improve.push(`Story is brief (${wc} words). Target 95–130 words (11–14 lines) covering Past -> Action -> Outcome.`);
    if (!hasPast) improve.push("Clarify 'What led to the situation' in the opening 1–2 lines.");
    if (actionHits.length < 3) improve.push("Show concrete step-by-step execution by the Hero rather than vague intentions.");
    if (!socialHits.length) improve.push("Involve peers/community/authorities where realistic to reflect Cooperation & Influencing Ability.");
    if (!hasOutcome) improve.push("End with a realistic, positive outcome showing the issue resolved.");
    if (negHits.length) improve.push(`Watch negative/passive words (${negHits.slice(0, 5).join(", ")}). Frame adversity constructively.`);
    if (!boxOk) improve.push("Always fill the PPDT Box (Characters, Age, Sex, Mood + Action line) in the first 30–45s.");

    return {
      evaluator_engine: "local-ssb-rubric (browser)",
      overall_score: score,
      verdict: guessVerdict(score),
      attempted_items: attempted,
      olq_scores,
      metrics: {
        word_count: wc,
        action_verbs_count: actionHits.length,
        planning_cues: planHits.length,
        social_cues: socialHits.length,
        negative_flags: negHits.length,
        time_taken_sec: actual_sec,
      },
      strengths,
      areas_to_improve: improve.length ? improve : ["Good structure and positive Hero action!"],
      item_feedback: [{
        item: `${test_type} Story Audit`,
        user_response: text.slice(0, 380) + (text.length > 380 ? "..." : ""),
        expected: "1) Hero + Past trigger (2 lines) -> 2) Concrete Hero actions & team coordination -> 3) Positive realistic outcome.",
        status: score >= 7 ? "strong" : "needs_work",
        note: `Hero=${hasHero}, Past=${hasPast}, ActionVerbs=${actionHits.length}, PositiveOutcome=${hasOutcome}`,
      }],
      next_drill: "Practice a 3-picture TAT rapid drill focusing on 2 lines Past, 6 lines Action, and 2 lines Outcome.",
    };
  }

  function evaluateWATLocal(prompt_payload, text, actual_sec, ebookMap = {}) {
    const wordsShown = (prompt_payload.words || []).map((w) => String(w).toUpperCase());
    const total = wordsShown.length || 1;
    const parsed = parseNumberedLines(text);

    const respByIdx = {};
    let seq = 1;
    for (const [num, sent] of parsed) {
      if (num !== null && num >= 1 && num <= total) {
        respByIdx[num] = sent;
      } else {
        while (seq in respByIdx && seq <= total) seq++;
        if (seq <= total) respByIdx[seq++] = sent;
      }
    }

    const attempted = Object.keys(respByIdx).length;
    const compPct = (attempted / total) * 100;
    let wordUsed = 0, posCnt = 0, negCnt = 0, selfCnt = 0;
    const lengths = [];
    const item_feedback = [];

    wordsShown.forEach((target, i) => {
      const idx = i + 1;
      const sent = (respByIdx[idx] || "").trim();
      if (!sent) {
        item_feedback.push({
          item: `${idx}. ${target}`,
          user_response: "(Blank / Missed)",
          expected: ebookMap[target] || `Write a crisp constructive sentence using '${target}' (6–10 words).`,
          status: "skipped",
          note: "Never leave a WAT word blank; train 15s reflex.",
        });
        return;
      }
      const toks = tokenize(sent);
      lengths.push(toks.length);
      const tset = new Set(toks);
      const stem = target.toLowerCase().slice(0, 4);
      const used = sent.toLowerCase().includes(target.toLowerCase()) || (stem.length >= 4 && toks.some((t) => t.startsWith(stem)));
      if (used) wordUsed++;

      const hasNeg = [...tset].some((t) => NEGATIVE_RED_FLAGS.has(t)) || ["not ", "never ", "shouldn't", "don't ", "no one"].some((p) => sent.toLowerCase().includes(p));
      if (hasNeg) negCnt++; else posCnt++;
      if (["i", "me", "my", "mine", "myself"].some((p) => tset.has(p))) selfCnt++;

      let status = "strong";
      const notes = [];
      if (!used) { status = "needs_work"; notes.push(`Target word '${target}' missing.`); }
      if (hasNeg) { status = "needs_work"; notes.push("Avoid negative/preachy phrasing; express constructive action."); }
      if (toks.length < 4) { status = "needs_work"; notes.push("Too brief — aim for a complete 5–10 word sentence."); }
      if (["i", "me", "my"].some((p) => tset.has(p))) notes.push("Tip: Prefer universal observations over 'I/my'.");

      item_feedback.push({
        item: `${idx}. ${target}`,
        user_response: sent,
        expected: ebookMap[target] || `Constructive officer-like sentence incorporating ${target}.`,
        status,
        note: notes.join(" ") || "Crisp, spontaneous, positive projection.",
      });
    });

    const avgLen = lengths.length ? Number((lengths.reduce((a, b) => a + b, 0) / lengths.length).toFixed(1)) : 0;
    const posRatio = (posCnt / Math.max(1, attempted)) * 100;
    const selfRatio = (selfCnt / Math.max(1, attempted)) * 100;

    let score = 3.5 + Math.min(3, (compPct / 100) * 3) + Math.min(2, (posRatio / 100) * 2) + Math.min(1, (wordUsed / Math.max(1, attempted)));
    if (selfRatio > 40) score -= 0.7;
    if (avgLen < 4.5 || avgLen > 14) score -= 0.5;
    score = clamp(score);

    return {
      evaluator_engine: "local-ssb-rubric (browser)",
      overall_score: score,
      verdict: guessVerdict(score),
      attempted_items: attempted,
      olq_scores: buildOLQMap(score, {
        SD: compPct >= 92 ? 0.7 : -0.8,
        PE: avgLen >= 5 && avgLen <= 11 ? 0.5 : -0.4,
        LI: posRatio >= 80 ? 0.5 : -0.6,
        SC: compPct >= 90 && posRatio >= 75 ? 0.4 : -0.3,
        ST: total >= 45 && compPct >= 90 ? 0.4 : 0,
      }),
      metrics: {
        completion_pct: Number(compPct.toFixed(1)),
        attempted,
        total_words: total,
        positivity_pct: Number(posRatio.toFixed(1)),
        avg_sentence_words: avgLen,
        first_person_pct: Number(selfRatio.toFixed(1)),
        time_taken_sec: actual_sec,
      },
      strengths: [
        compPct >= 90 ? `Excellent 15s reflex speed: attempted ${attempted}/${total} (${compPct.toFixed(0)}%).` : `Submitted ${attempted}/${total} WAT responses.`,
        ...(posRatio >= 75 ? [`Strong constructive mindset (${posRatio.toFixed(0)}% positive associations).`] : []),
      ],
      areas_to_improve: [
        ...(compPct < 90 ? [`Completed ${attempted}/${total}. Keep sentences 5–8 words so you never fall behind the 15s clock.`] : []),
        ...(posRatio < 75 ? ["Convert negative trigger words (FEAR, FAILURE) into constructive universal truths."] : []),
        ...(selfRatio > 35 ? [`${selfRatio.toFixed(0)}% used 'I/me/my'. Balance with objective universal statements.`] : []),
      ],
      item_feedback: item_feedback.slice(0, 60),
      next_drill: "Run a 60-word WAT set at 15s auto-advance aiming for 58+ crisp sentences.",
    };
  }

  function evaluateSRTLocal(prompt_payload, text, actual_sec) {
    const sits = prompt_payload.situations || [];
    const total = sits.length || 1;
    const parsed = parseNumberedLines(text);

    const respByIdx = {};
    let seq = 1;
    for (const [num, sent] of parsed) {
      if (num !== null && num >= 1 && num <= total) respByIdx[num] = sent;
      else {
        while (seq in respByIdx && seq <= total) seq++;
        if (seq <= total) respByIdx[seq++] = sent;
      }
    }

    const attempted = Object.keys(respByIdx).length;
    const compPct = (attempted / total) * 100;
    let practicalCnt = 0, incompleteCnt = 0;
    const item_feedback = [];

    sits.forEach((sit, i) => {
      const idx = i + 1;
      const sitText = typeof sit === "object" ? sit.text : String(sit);
      const ans = (respByIdx[idx] || "").trim();
      if (!ans) {
        item_feedback.push({
          item: `${idx}. ${sitText.slice(0, 110)}`,
          user_response: "(Skipped)",
          expected: "Immediate practical action -> resolve root cause -> complete original obligation.",
          status: "skipped",
          note: "Aim for ~25–30s per situation.",
        });
        return;
      }
      const toks = tokenize(ans);
      const tset = new Set(toks);
      const hasAction = [...tset].some((t) => ACTION_VERBS.has(t) || PLANNING_WORDS.has(t) || COURAGE_WORDS.has(t));
      const hasNeg = [...tset].some((t) => NEGATIVE_RED_FLAGS.has(t));
      const tooShort = toks.length < 4;

      let status = "needs_work", note = "";
      if (hasAction && !hasNeg && !tooShort) {
        practicalCnt++;
        status = "strong";
        note = "Practical, decisive, action-complete reaction.";
      } else if (tooShort) {
        incompleteCnt++;
        note = "Too brief — specify concrete steps and closure.";
      } else if (hasNeg) {
        note = "Avoid avoidance/helplessness; show calm command.";
      } else {
        note = "Include concrete action verbs showing how you resolved the issue AND completed your duty.";
      }

      item_feedback.push({
        item: `${idx}. ${sitText.slice(0, 110)}`,
        user_response: ans,
        expected: "Immediate stabilization + informing/coordinating + completing own duty.",
        status,
        note,
      });
    });

    const pracPct = (practicalCnt / Math.max(1, attempted)) * 100;
    const score = clamp(3.2 + (compPct / 100) * 3.4 + (pracPct / 100) * 3.2 - incompleteCnt * 0.15);

    return {
      evaluator_engine: "local-ssb-rubric (browser)",
      overall_score: score,
      verdict: guessVerdict(score),
      attempted_items: attempted,
      olq_scores: buildOLQMap(score, {
        SD: compPct >= 88 ? 0.7 : -0.7,
        EI: pracPct >= 75 ? 0.5 : -0.4,
        SR: pracPct >= 75 ? 0.5 : -0.3,
        CU: pracPct >= 70 ? 0.4 : -0.2,
        ST: total >= 45 && compPct >= 85 ? 0.4 : -0.3,
      }),
      metrics: {
        completion_pct: Number(compPct.toFixed(1)),
        attempted,
        total_situations: total,
        practical_action_pct: Number(pracPct.toFixed(1)),
        time_taken_sec: actual_sec,
      },
      strengths: [
        compPct >= 85 ? `High SRT endurance: tackled ${attempted}/${total} (${compPct.toFixed(0)}%).` : `Attempted ${attempted}/${total} situations.`,
        ...(pracPct >= 75 ? [`Strong practical execution in ${pracPct.toFixed(0)}% of attempted items.`] : []),
      ],
      areas_to_improve: [
        ...(compPct < 85 ? [`Completion was ${attempted}/${total}. Target 52–60/60 in 30 mins using crisp 1–2 line telegraphic actions.`] : []),
        ...(pracPct < 75 ? ["State WHO you called, WHAT concrete action you took, and HOW you resumed your original duty."] : []),
      ],
      item_feedback: item_feedback.slice(0, 60),
      next_drill: "Practice a full 60-situation SRT deck in 30 minutes.",
    };
  }

  function evaluateSDTOrGeneralLocal(test_type, prompt_payload, text, actual_sec) {
    const low = text.toLowerCase();
    const words = tokenize(text);
    const wc = words.length;
    const wset = new Set(words);

    if (test_type === "SDT") {
      const perspectives = {
        Parents: ["parent", "father", "mother", "family"].some((k) => low.includes(k)),
        "Teachers / Superiors": ["teacher", "professor", "mentor", "boss", "senior", "faculty"].some((k) => low.includes(k)),
        "Friends / Peers": ["friend", "peer", "classmate", "colleague"].some((k) => low.includes(k)),
        "Self Opinion": ["myself", "i think", "strength", "weakness", "my opinion"].some((k) => low.includes(k)),
        "Future / Improvement": ["improve", "become", "goal", "future", "aspire", "work on"].some((k) => low.includes(k)),
      };
      const covered = Object.values(perspectives).filter(Boolean).length;
      const cliches = CLICHE_WEAKNESSES.filter((c) => low.includes(c));
      const score = clamp(4.0 + covered * 0.9 + (wc >= 150 ? 0.8 : 0) - cliches.length * 0.8);
      const missing = Object.entries(perspectives).filter(([, v]) => !v).map(([k]) => k);

      return {
        evaluator_engine: "local-ssb-rubric (browser)",
        overall_score: score,
        verdict: guessVerdict(score),
        attempted_items: covered,
        olq_scores: buildOLQMap(score, { PE: wc >= 150 ? 0.5 : -0.5, SA: covered === 5 ? 0.4 : -0.4, SC: cliches.length ? -0.5 : 0.4 }),
        metrics: { word_count: wc, perspectives_covered: `${covered}/5`, cliches_detected: cliches.length, time_taken_sec: actual_sec },
        strengths: [`Covered ${covered}/5 SDT perspectives (${wc} words).`],
        areas_to_improve: [
          ...(missing.length ? [`Missing viewpoint(s): ${missing.join(", ")}.`] : []),
          ...(cliches.length ? [`Avoid cliché weaknesses (${cliches.join(", ")}).`] : []),
          ...(wc < 130 ? [`Only ${wc} words; aim for 180–260 words across 5 paragraphs.`] : []),
        ],
        item_feedback: Object.entries(perspectives).map(([k, v]) => ({
          item: k, user_response: v ? "Covered" : "Missing", expected: "2–4 honest sentences backed by real habits", status: v ? "strong" : "skipped", note: "",
        })),
        next_drill: "Cross-check your SDT strengths/weaknesses against your PIQ form.",
      };
    }

    const actionHits = [...wset].filter((w) => ACTION_VERBS.has(w) || PLANNING_WORDS.has(w) || COURAGE_WORDS.has(w));
    const score = clamp(4.8 + Math.min(2.5, wc / 45) + Math.min(1.8, actionHits.length * 0.35));
    return {
      evaluator_engine: "local-ssb-rubric (browser)",
      overall_score: score,
      verdict: guessVerdict(score),
      attempted_items: wc >= 15 ? 1 : 0,
      olq_scores: buildOLQMap(score, { PE: wc >= 90 ? 0.5 : -0.3, OA: test_type === "GPE" && actionHits.length >= 3 ? 0.5 : 0 }),
      metrics: { word_count: wc, action_planning_cues: actionHits.length, time_taken_sec: actual_sec },
      strengths: [`Clear structured response (${wc} words) with ${actionHits.length} planning/action markers.`],
      areas_to_improve: [
        test_type === "GPE"
          ? "Explicitly mention Priorities (Life > Major Hazard > Minor), Time-Distance math, Resource Split, and Regrouping."
          : "Use crisp Intro -> 3 Core Dimensions -> Balanced Way Forward structure.",
      ],
      item_feedback: [{
        item: `${test_type} Assessment`,
        user_response: text.slice(0, 350),
        expected: "Structured, practical, officer-like delivery",
        status: score >= 7 ? "strong" : "needs_work",
        note: `Action/Plan keywords: ${actionHits.slice(0, 8).join(", ") || "Few detected"}`,
      }],
      next_drill: "Practice another timed GTO/PI prompt.",
    };
  }

  async function evaluateSubmission({ test_type, prompt_payload, submitted_text, uploaded_images, planned_sec, actual_sec, answers_map, ebookMap, force_local = false, onStatus = null, signal = null }) {
    if (test_type === "OIR") {
      return evaluateOIR(prompt_payload, answers_map || {}, actual_sec);
    }

    const cfg = SSBStorage.loadConfig();
    const apiKey = (cfg.gemini_api_key || "").trim();
    const model = cfg.gemini_model || "gemini-3.8-flash";
    let geminiErr = null;

    if (apiKey && !force_local) {
      const { parsed, error, userAborted } = await callGeminiMultimodal({
        test_type, prompt_payload, submitted_text, uploaded_images,
        planned_sec, actual_sec, api_key: apiKey, model, onStatus, signal,
      });
      if (userAborted) {
        return { user_aborted: true, error: error || "Evaluation stopped by user." };
      }
      if (parsed && typeof parsed.overall_score === "number") {
        return parsed;
      }
      geminiErr = error;
    }

    let out;
    if (test_type === "PPDT" || test_type === "TAT") {
      out = evaluateStoryLocal(test_type, prompt_payload, submitted_text, planned_sec, actual_sec);
    } else if (test_type === "WAT") {
      out = evaluateWATLocal(prompt_payload, submitted_text, actual_sec, ebookMap);
    } else if (test_type === "SRT") {
      out = evaluateSRTLocal(prompt_payload, submitted_text, actual_sec);
    } else {
      out = evaluateSDTOrGeneralLocal(test_type, prompt_payload, submitted_text, actual_sec);
    }

    if (geminiErr) out.gemini_error = geminiErr;
    return out;
  }

  return { runTesseractOCR, evaluateSubmission, extractCallupWithGemini };
})();
