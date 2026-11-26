# SSB Command Prep — SSC (Tech)-68 Real-Time Simulator & AI Assessor

A 100% static, privacy-isolated web application for Indian Armed Forces **SSB (Services Selection Board)** preparation, tailored for **SSC (Tech)-68 (Selection Centre North, Jalandhar)**.

## Features
- **5-Day Timed Test Simulators (with Web Audio cues):**
  - **Day 1 — Screening:** OIR (`26` sets, `350` questions including visual cube & matrix problems + OIR 1–5 grading) and PPDT (`30s` hazy picture → `4m` paper story + Box → narration).
  - **Day 2 — Psychology:** TAT (`96` pictures + 12th Blank Slide, `30s + 4m/slide`), WAT (`17` decks / `567` words at `15s` auto-flash), SRT (`7` decks / `420` situations in `30m`), SDT (`15m` across 5 perspectives).
  - **Day 3–4 — GTO & Personal Interview:** Visual SVG-mapped GPE scenarios, `15m` GD topics, `3m+3m` Lecturette card draw, PIQ builder, and 4 CIQ/Engineering/Army PI question packs.
- **Paper-First Workflow & Dual-Mode AI Evaluation:**
  - **With Personal Gemini API Key:** Uploaded handwritten sheet photos + stimulus pictures + PIQ context go directly from the user's browser to Gemini Multimodal (`gemini-2.5-pro` / `gemini-2.5-flash`).
  - **Without API Key:** `Tesseract.js` OCR runs locally in the browser and feeds the built-in JS DIPR Local SSB Rubric Engine.
- **Per-User Browser Isolation:** Attempts and uploaded photos live in each visitor's `IndexedDB`; PIQ, checklist, and personal API key live in `localStorage`. Includes `.json` Backup/Restore and 1-click **Copy Progress Brief for AI Chat**.

## Local Testing (1:1 with Vercel Production)
```bash
./local_server.sh 8765
# Open http://127.0.0.1:8765
```

## Deploy to Vercel
1. Push this repository to GitHub (`https://github.com/15Sachin2000/ssb-command-prep`).
2. Open [vercel.com/new](https://vercel.com/new), import `ssb-command-prep`, leave **Root Directory** as `./` and **Framework Preset** as `Other`, and click **Deploy**.
