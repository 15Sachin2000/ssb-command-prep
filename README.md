# SSB Command Prep — Real-Time Simulator & AI Assessor

A 100% static, privacy-isolated web application for **Indian Armed Forces SSB (Services Selection Board)** preparation across all entries (NDA, CDS, AFCAT, SSC Tech, TES, TGC, JAG, NCC, etc.).

Built around a **paper-first testing workflow**: practice with authentic SSB timers and audio cues, write your answers on paper, upload photos of your handwritten sheets (or type/dictate), and receive structured **15 Officer-Like Qualities (OLQ)** evaluations, speed metrics, and progress tracking.

---

## How It Works (Architecture & Flow)

```text
Timed SSB Simulator (Web Audio cues + Sealed Pictures + Unseen-First Short Drills)
        │
        ▼
Write on A4 Paper ──► Auto-Saved Draft (IndexedDB v2) ──► Upload Photos / Type / 🎤 Dictate
        │
        ├──► [With Personal Gemini API Key] (Stored only in user's localStorage)
        │         └─► Sends Stimulus Image(s) + Handwritten Photo(s) + PIQ
        │             directly from browser to Gemini Multimodal
        │             (45s/75s timeout, 404/503/429 failover, live timer & ✕ Stop AI)
        │
        └──► [Without API Key — 100% Offline/Free Fallback]
                  └─► Canvas Grayscale Preprocessing + Tesseract.js OCR (or Dictation)
                      ─► Built-in JS DIPR Local SSB Rubric Engine
        │
        ▼
Saved to Browser IndexedDB ──► 15-OLQ Radar, Unseen Bank Progress & Copy Brief for AI Chat
```

### Key Features & Privacy Design
- **Zero shared database / zero shared quota:** Every user's attempts, uploaded handwritten sheet photos, pending drafts, call-up dossier, PIQ form, checklist state, and personal Gemini API key stay strictly inside **their own browser** (`IndexedDB` + `localStorage`).
- **Retroactive Unseen & Unanswered Question Tracking:** Automatically adapts all previously saved `IndexedDB` attempts so short sprints (TAT 6 Unseen Slides, WAT Quick 15 Unanswered, SRT Quick 20 Unanswered, OIR Quick 15 Unseen, Random Unseen PPDT / GTO / IO) prioritize unanswered questions without repeating done items. Includes per-module progress bars, filter pills, and cycle reset buttons.
- **Pending Draft Auto-Save & Recovery:** Automatically saves uploaded sheet photos, OCR output, and draft answers in `IndexedDB` (`drafts` store) so refreshing or stopping mid-evaluation lets you resume safely from the Dashboard or top banner.
- **Resilient AI Requests & Recovery:** In-flight mutex locks prevent duplicate API calls, adaptive request timeouts prevent indefinite hangs on stalled `503`/`429` responses, models fail over automatically, and error banners provide **↻ Retry with Gemini AI**, **Evaluate Without AI (Local Rubric)**, **⚙ Change Model / API Key**, and **📋 Copy for AI Chat**.
- **AI Call-Up Letter Dossier Extractor:** Upload your official SSB Call-Up Letter PDF, screenshots, or text in the **Call-Up Letter Dossier** tab to extract your Entry, Selection Board, reporting schedule, joining orders, cut-offs, and tailored document/kit checklist via your Gemini API key (with an optional auto-sync to your Candidate Profile in Settings and a universal SSB starter checklist out of the box).
- **Cross-Device JSON Backup:** Export or restore all attempts, PIQ, call-up dossier, and checklist state via JSON (excluding your API key for safety).

---

## Modules & Extracted Material Bank

| SSB Stage | Module | What's Included |
|---|---|---|
| **Day 1 — Screening** | **OIR Intelligence Test** | **26 topic sets across 13 topics (282 unique questions)** + **All-Topics SSB Mock Tests (`40 Qs / 17m`, `50 Qs / 22m`, `20 Qs / 8.5m`)**, **Quick 15 Unseen Sprint**, cropped Cube diagrams & exact OIR 1–5 + per-topic grading |
| **Day 1 — Screening** | **PPDT** | **6 sealed PPDT cards** (with optional projector haze simulation), `30s` view → `1m` Box & Action → `4m` Story writing → narration cue + unseen card tracking |
| **Day 2 — Psychology** | **TAT** | **96 sealed pictures** + 12th Blank Slide (`30s` view + `4m` write per slide) with **Full 12 Unseen**, **Half Battery (6 Unseen)** & **Single Unseen Sprint** |
| **Day 2 — Psychology** | **WAT** | **17 decks / 567 unique words**; `15s` auto-advancing projector with **Quick 15 / 30 / Full 60 Unanswered** and per-deck unseen tracking |
| **Day 2 — Psychology** | **SRT** | **7 decks / 420 situations** in booklet or focus-card view with `30:00` countdown, **Quick 20 / 30 / 60 Unanswered** across decks, and per-booklet unseen tracking |
| **Day 2 — Psychology** | **SDT** | `15:00` timer covering all 5 mandatory assessor perspectives with completion history |
| **Day 3–4 — GTO & PI** | **GPE, GD & Lecturette** | **4 Visual SVG-Mapped GPE scenarios**, **6 multi-angle GD topics** (`15m`), random 4-topic **Lecturette card draw** (`3m` prep + `3m` speech with `2:30` bell), prioritizing unseen prompts |
| **Day 2–4 — Interview** | **PIQ & Rapid-Fire PI** | Persistent generic PIQ builder + **IO Rapid-Fire Question Bank** with unseen question tracking |
| **Doctrine & Call-Up** | **Research & Call-Up Dossier** | 5-Day SSB schedule, 15 OLQ reference, universal SSB document/kit checklist, and **AI Call-Up Letter PDF/Photo/Text Extractor Modal** |

---

## Proof of Working (Live Application Screenshots)

Captured live from `http://127.0.0.1:8765` with zero console errors and zero failed network requests:

### 1. Command Dashboard (15-OLQ Radar, Trajectory & Readiness)
![Command Dashboard](docs/screenshots/dashboard.png)

### 2. Sealed TAT Simulator (Pictures Hidden Until 30s Timer Starts)
![Sealed TAT Simulator](docs/screenshots/tat_sealed.png)

### 3. Day 1 OIR Test (Cropped Visual Cube Sets)
![OIR Cube Sets](docs/screenshots/oir_cubes.png)

### 4. Evaluation Report Modal (15-OLQ Breakdown & Verdict)
![WAT Evaluation Report](docs/screenshots/wat_evaluation.png)

### 5. Day 3–4 GTO (Visual SVG-Mapped GPE, Lecturette & GD)
![GPE Visual Maps and GD](docs/screenshots/gto_maps.png)

---

## Run Locally
```bash
cd /Users/sachinkanyal/Documents/repo/ssb-command-prep
./local_server.sh 8765
# Open http://127.0.0.1:8765
```
