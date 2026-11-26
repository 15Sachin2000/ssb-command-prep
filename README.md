# SSB Command Prep — Real-Time Simulator & AI Assessor

A 100% static, privacy-isolated web application for **Indian Armed Forces SSB (Services Selection Board)** preparation, tailored for **SSC (Tech)-68 (Selection Centre North, Jalandhar)** and general SSB aspirants.

Built around a **paper-first testing workflow**: practice with authentic SSB timers and audio cues, write your answers on paper, upload photos of your handwritten sheets (or type/dictate), and receive structured **15 Officer-Like Qualities (OLQ)** evaluations, speed metrics, and progress tracking.

---

## How It Works (Architecture & Flow)

```text
Timed SSB Simulator (Web Audio cues + Sealed Pictures + 15s/30s/4m/30m Clocks)
        │
        ▼
Write on A4 Paper ──► Upload Sheet Photo(s) / Type / 🎤 Voice Dictate
        │
        ├──► [With Personal Gemini API Key] (Stored only in user's localStorage)
        │         └─► Sends Stimulus Image(s) + Handwritten Photo(s) + PIQ
        │             directly from browser to Gemini Multimodal (with 404/503/429 auto-failover)
        │
        └──► [Without API Key — 100% Offline/Free Fallback]
                  └─► Canvas Grayscale Preprocessing + Tesseract.js OCR (or Dictation)
                      ─► Built-in JS DIPR Local SSB Rubric Engine
        │
        ▼
Saved to Browser IndexedDB ──► 15-OLQ Radar, Trajectory Chart & 1-Click Copy Brief for AI Chat
```

### Key Privacy & Isolation Design
- **Zero shared database / zero shared quota:** Every user's attempts, uploaded handwritten sheet photos, PIQ form, checklist state, and personal Gemini API key stay strictly inside **their own browser** (`IndexedDB` for attempts/photos + `localStorage` for settings/PIQ/key).
- **Concurrency & Error Recovery:** Built-in in-flight mutex locks prevent duplicate API calls on rapid clicks, pinned loading banners show evaluation progress, and error banners offer **↻ Retry with Gemini AI**, **Evaluate Without AI (Local Rubric)**, **⚙ Change Model / API Key**, and **📋 Copy for AI Chat**.
- **Cross-Device Backup:** Export or restore all attempts, PIQ, and checklist state via JSON (excluding your API key for safety).

---

## Modules & Extracted Material Bank

| SSB Stage | Module | What's Included |
|---|---|---|
| **Day 1 — Screening** | **OIR Intelligence Test** | **26 sets / 350 questions** (Verbal, Quant, Clocks, Blood Relations, Directions, Syllogisms, Visual Mirror/Water/Matrix SVGs, and **45 cropped Cube diagrams** without answer spoilers) + exact OIR 1–5 grading |
| **Day 1 — Screening** | **PPDT** | **6 sealed PPDT cards** (with optional projector haze simulation), `30s` view → `4m` Box & Story writing → narration cue |
| **Day 2 — Psychology** | **TAT** | **96 sealed pictures** + 12th Blank Slide (`30s` view + `4m` write per slide), prioritizing unseen cards |
| **Day 2 — Psychology** | **WAT** | **17 decks / 567 unique words** + 100 sample words with qualities; `15s` high-contrast auto-advancing projector |
| **Day 2 — Psychology** | **SRT** | **7 decks / 420 situations** in booklet or focus-card view with `30:00` countdown |
| **Day 2 — Psychology** | **SDT** | `15:00` timer covering all 5 mandatory assessor perspectives |
| **Day 3–4 — GTO & PI** | **GPE, GD & Lecturette** | **4 Visual SVG-Mapped GPE scenarios**, **6 multi-angle GD topics** (`15m`), random 4-topic **Lecturette card draw** (`3m` prep + `3m` speech with `2:30` warning bell) |
| **Day 2–4 — Interview** | **PIQ & Rapid-Fire PI** | Persistent PIQ builder + **4 CIQ / SSC(Tech)-68 Engineering / Army / Situational interview packs** |
| **Doctrine & Call-Up** | **Research & SSC(T)-68 Dossier** | 5-Day schedule, 15 OLQ reference, 4 Coaching Lesson Plans, SCN Jalandhar reporting orders, stream cutoffs, and interactive 20-item checklist |

---

## Proof of Working (Live Application Screenshots)

All screenshots below were captured live from `http://127.0.0.1:8765` at `1440×900` with zero console errors and zero failed network requests:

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

### 6. SSC (Tech)-68 SCN Jalandhar Call-Up Dossier & Checklist
![SSC Tech 68 Dossier](docs/screenshots/ssc_tech_68_dossier.png)

---

## Run Locally (1:1 Match with Vercel Production)
```bash
cd /Users/sachinkanyal/Documents/repo/ssb-command-prep
./local_server.sh 8765
# Open http://127.0.0.1:8765
```

## Deploy to Vercel (Free Static Hosting)
1. Push this repository to GitHub (`https://github.com/15Sachin2000/ssb-command-prep`).
2. Import the repository at [vercel.com/new](https://vercel.com/new) with **Root Directory** = `./` and **Framework Preset** = `Other`.
3. Click **Deploy** (`.vercelignore` excludes `mac_native/`, `docs/`, and helper scripts so only the `~15 MB` web app is deployed).
