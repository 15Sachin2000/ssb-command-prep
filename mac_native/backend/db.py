"""SQLite persistence and analytics for SSB Command Prep."""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path("/Users/sachinkanyal/.gemini/antigravity/scratch/ssb-command-prep")
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "ssb_prep.db"
CONFIG_PATH = DATA_DIR / "config.json"

OLQ_CODES = [
    "EI", "RA", "OA", "PE",
    "SA", "CO", "SR",
    "IN", "SC", "SD", "IG", "LI",
    "DE", "CU", "ST",
]

OLQ_FACTORS = {
    "Factor I: Planning & Organising": ["EI", "RA", "OA", "PE"],
    "Factor II: Social Adjustment": ["SA", "CO", "SR"],
    "Factor III: Social Effectiveness": ["IN", "SC", "SD", "IG", "LI"],
    "Factor IV: Dynamic": ["DE", "CU", "ST"],
}


def get_conn() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS attempts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            test_type TEXT NOT NULL,
            deck_id TEXT,
            deck_name TEXT,
            mode TEXT NOT NULL,
            duration_planned_sec INTEGER NOT NULL,
            duration_actual_sec INTEGER NOT NULL,
            total_items INTEGER NOT NULL DEFAULT 1,
            attempted_items INTEGER NOT NULL DEFAULT 0,
            prompt_payload TEXT NOT NULL,
            submitted_text TEXT NOT NULL,
            ocr_text TEXT DEFAULT '',
            ocr_confidence REAL DEFAULT 0.0,
            uploaded_files TEXT DEFAULT '[]',
            evaluator_engine TEXT NOT NULL,
            overall_score REAL NOT NULL,
            verdict TEXT NOT NULL,
            olq_scores TEXT NOT NULL,
            evaluation_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS checklist_state (
            item_id TEXT PRIMARY KEY,
            checked INTEGER NOT NULL DEFAULT 0,
            notes TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS piq_profile (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            data_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """
    )
    conn.commit()
    conn.close()


def load_config() -> dict:
    if CONFIG_PATH.exists():
        try:
            return json.loads(CONFIG_PATH.read_text())
        except Exception:
            pass
    return {
        "candidate_name": "Candidate",
        "entry": "SSC (Tech)-68 (Apr 2027)",
        "board": "Selection Centre North, Jalandhar",
        "chest_no": "01",
        "gemini_api_key": "",
        "gemini_model": "gemini-2.5-flash",
    }


def save_config(updates: dict) -> dict:
    cfg = load_config()
    for k, v in updates.items():
        if k == "gemini_api_key" and isinstance(v, str) and v.startswith("***"):
            continue
        cfg[k] = v
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2))
    return cfg


def save_attempt(record: dict) -> int:
    conn = get_conn()
    cur = conn.cursor()
    now = datetime.now(timezone.utc).isoformat()
    cur.execute(
        """
        INSERT INTO attempts (
            created_at, test_type, deck_id, deck_name, mode,
            duration_planned_sec, duration_actual_sec, total_items, attempted_items,
            prompt_payload, submitted_text, ocr_text, ocr_confidence, uploaded_files,
            evaluator_engine, overall_score, verdict, olq_scores, evaluation_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            now,
            record["test_type"],
            record.get("deck_id", ""),
            record.get("deck_name", ""),
            record.get("mode", "paper"),
            int(record.get("duration_planned_sec", 0)),
            int(record.get("duration_actual_sec", 0)),
            int(record.get("total_items", 1)),
            int(record.get("attempted_items", 0)),
            json.dumps(record.get("prompt_payload", {})),
            record.get("submitted_text", ""),
            record.get("ocr_text", ""),
            float(record.get("ocr_confidence", 0.0)),
            json.dumps(record.get("uploaded_files", [])),
            record.get("evaluator_engine", "local-rubric"),
            float(record.get("overall_score", 0.0)),
            record.get("verdict", ""),
            json.dumps(record.get("olq_scores", {})),
            json.dumps(record.get("evaluation_json", {})),
        ),
    )
    attempt_id = cur.lastrowid
    conn.commit()
    conn.close()
    return attempt_id


def update_attempt_evaluation(attempt_id: int, engine: str, overall_score: float, verdict: str, olq_scores: dict, eval_json: dict):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE attempts
        SET evaluator_engine = ?, overall_score = ?, verdict = ?, olq_scores = ?, evaluation_json = ?
        WHERE id = ?
        """,
        (engine, float(overall_score), verdict, json.dumps(olq_scores), json.dumps(eval_json), attempt_id),
    )
    conn.commit()
    conn.close()


def get_attempt(attempt_id: int) -> dict | None:
    conn = get_conn()
    row = conn.execute("SELECT * FROM attempts WHERE id = ?", (attempt_id,)).fetchone()
    conn.close()
    if not row:
        return None
    return _row_to_attempt(row)


def list_attempts(limit: int = 50, test_type: str | None = None) -> list[dict]:
    conn = get_conn()
    if test_type:
        rows = conn.execute(
            "SELECT * FROM attempts WHERE test_type = ? ORDER BY id DESC LIMIT ?",
            (test_type, limit),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM attempts ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    conn.close()
    return [_row_to_attempt(r) for r in rows]


def _row_to_attempt(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "created_at": row["created_at"],
        "test_type": row["test_type"],
        "deck_id": row["deck_id"],
        "deck_name": row["deck_name"],
        "mode": row["mode"],
        "duration_planned_sec": row["duration_planned_sec"],
        "duration_actual_sec": row["duration_actual_sec"],
        "total_items": row["total_items"],
        "attempted_items": row["attempted_items"],
        "prompt_payload": json.loads(row["prompt_payload"] or "{}"),
        "submitted_text": row["submitted_text"],
        "ocr_text": row["ocr_text"],
        "ocr_confidence": row["ocr_confidence"],
        "uploaded_files": json.loads(row["uploaded_files"] or "[]"),
        "evaluator_engine": row["evaluator_engine"],
        "overall_score": row["overall_score"],
        "verdict": row["verdict"],
        "olq_scores": json.loads(row["olq_scores"] or "{}"),
        "evaluation": json.loads(row["evaluation_json"] or "{}"),
    }


def get_progress_summary() -> dict:
    attempts = list_attempts(limit=500)
    if not attempts:
        return {
            "total_attempts": 0,
            "average_score": 0.0,
            "completion_rate": 0.0,
            "total_practice_minutes": 0,
            "olq_averages": {c: 0.0 for c in OLQ_CODES},
            "factor_averages": {f: 0.0 for f in OLQ_FACTORS},
            "by_test_type": {},
            "weakest_olqs": [],
            "strongest_olqs": [],
            "trend": [],
            "readiness_judgment": {
                "status": "Baseline Pending",
                "summary": "Complete at least 1 timed drill (PPDT, TAT, WAT, SRT, or OIR) to generate your OLQ baseline and SSB readiness judgment.",
                "recommended_next_drill": "PPDT or WAT 60-Word Drill",
            },
        }

    total = len(attempts)
    avg_score = round(sum(a["overall_score"] for a in attempts) / total, 2)
    total_sec = sum(max(0, a["duration_actual_sec"]) for a in attempts)

    comp_ratios = []
    for a in attempts:
        if a["total_items"] > 0:
            comp_ratios.append(min(1.0, a["attempted_items"] / a["total_items"]))
    avg_comp = round((sum(comp_ratios) / len(comp_ratios)) * 100, 1) if comp_ratios else 0.0

    olq_sums = {c: 0.0 for c in OLQ_CODES}
    olq_counts = {c: 0 for c in OLQ_CODES}
    by_type = {}

    for a in attempts:
        tt = a["test_type"]
        bucket = by_type.setdefault(tt, {"count": 0, "scores": [], "completion_pcts": []})
        bucket["count"] += 1
        bucket["scores"].append(a["overall_score"])
        if a["total_items"] > 0:
            bucket["completion_pcts"].append(min(100.0, (a["attempted_items"] / a["total_items"]) * 100.0))

        for code, val in (a.get("olq_scores") or {}).items():
            if code in olq_sums and isinstance(val, (int, float)) and val > 0:
                olq_sums[code] += float(val)
                olq_counts[code] += 1

    olq_averages = {
        c: round(olq_sums[c] / olq_counts[c], 2) if olq_counts[c] > 0 else 0.0
        for c in OLQ_CODES
    }
    factor_averages = {}
    for fname, codes in OLQ_FACTORS.items():
        vals = [olq_averages[c] for c in codes if olq_averages[c] > 0]
        factor_averages[fname] = round(sum(vals) / len(vals), 2) if vals else 0.0

    by_type_summary = {}
    for tt, b in by_type.items():
        scores = b["scores"]
        by_type_summary[tt] = {
            "count": b["count"],
            "avg_score": round(sum(scores) / len(scores), 2),
            "latest_score": round(scores[0], 2),
            "best_score": round(max(scores), 2),
            "avg_completion_pct": round(sum(b["completion_pcts"]) / len(b["completion_pcts"]), 1) if b["completion_pcts"] else 0.0,
        }

    scored_olqs = [(c, v) for c, v in olq_averages.items() if v > 0]
    scored_olqs.sort(key=lambda x: x[1])
    weakest = [{"code": c, "score": v} for c, v in scored_olqs[:4]]
    strongest = [{"code": c, "score": v} for c, v in list(reversed(scored_olqs))[:4]]

    # Chronological trend (last 20 attempts)
    trend = [
        {
            "id": a["id"],
            "date": a["created_at"][:10],
            "test_type": a["test_type"],
            "score": a["overall_score"],
            "verdict": a["verdict"],
        }
        for a in reversed(attempts[:20])
    ]

    # Readiness Judgment
    tests_covered = len(by_type_summary)
    if avg_score >= 7.5 and avg_comp >= 85 and tests_covered >= 3:
        status = "Strong Recommendation Trajectory"
        summary = f"Averaging {avg_score}/10 across {total} sessions ({tests_covered} test modules) with {avg_comp}% speed completion. Maintain consistency across Manasa-Vacha-Karmana."
    elif avg_score >= 6.0 and avg_comp >= 70:
        status = "Borderline / Developing — Sharpen Weak OLQs"
        summary = f"Averaging {avg_score}/10 ({avg_comp}% completion). Solid foundation, but assessors will probe consistency and speed under full 60-item pressure."
    else:
        status = "Foundation Building — High-Focus Drills Needed"
        summary = f"Averaging {avg_score}/10 ({avg_comp}% completion). Focus on completing 100% of WAT/SRT items within time and structuring TAT/PPDT stories with clear Past-Present-Future action."

    # Suggest next drill based on gaps
    missing = [t for t in ["PPDT", "OIR", "TAT", "WAT", "SRT", "SDT", "LECTURETTE"] if t not in by_type_summary]
    if missing:
        next_drill = f"Attempt {missing[0]} to broaden your 5-day SSB coverage"
    elif weakest:
        next_drill = f"Target OLQ {weakest[0]['code']} ({weakest[0]['score']}/10) with a timed SRT/TAT paper drill"
    else:
        next_drill = "Run a full Day-2 Psychology timed sequence (TAT -> WAT -> SRT -> SDT)"

    return {
        "total_attempts": total,
        "average_score": avg_score,
        "completion_rate": avg_comp,
        "total_practice_minutes": round(total_sec / 60),
        "olq_averages": olq_averages,
        "factor_averages": factor_averages,
        "by_test_type": by_type_summary,
        "weakest_olqs": weakest,
        "strongest_olqs": strongest,
        "trend": trend,
        "readiness_judgment": {
            "status": status,
            "summary": summary,
            "recommended_next_drill": next_drill,
        },
    }


def get_checklist() -> dict:
    conn = get_conn()
    rows = conn.execute("SELECT item_id, checked, notes, updated_at FROM checklist_state").fetchall()
    conn.close()
    return {r["item_id"]: {"checked": bool(r["checked"]), "notes": r["notes"], "updated_at": r["updated_at"]} for r in rows}


def set_checklist_item(item_id: str, checked: bool, notes: str = ""):
    conn = get_conn()
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        INSERT INTO checklist_state (item_id, checked, notes, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(item_id) DO UPDATE SET checked = excluded.checked, notes = excluded.notes, updated_at = excluded.updated_at
        """,
        (item_id, 1 if checked else 0, notes, now),
    )
    conn.commit()
    conn.close()


def get_piq() -> dict:
    conn = get_conn()
    row = conn.execute("SELECT data_json FROM piq_profile WHERE id = 1").fetchone()
    conn.close()
    if row:
        return json.loads(row["data_json"])
    return {
        "full_name": "",
        "father_name": "",
        "mother_name": "",
        "dob": "",
        "home_town": "",
        "education_10th_pct": "",
        "education_12th_pct": "",
        "grad_stream": "Computer Science / Engineering",
        "grad_pct": "",
        "hobbies": "",
        "sports": "",
        "extracurricular": "",
        "positions_of_responsibility": "",
        "ncc_experience": "No",
        "previous_attempts": "0",
        "why_armed_forces": "",
        "strengths": "",
        "weaknesses": "",
    }


def save_piq(data: dict) -> dict:
    conn = get_conn()
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        INSERT INTO piq_profile (id, data_json, updated_at)
        VALUES (1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at
        """,
        (json.dumps(data), now),
    )
    conn.commit()
    conn.close()
    return data


def export_progress_markdown(attempt_id: int | None = None) -> str:
    """Generate a clean Markdown SSB progress/attempt dossier ready to paste into any AI chat."""
    cfg = load_config()
    piq = get_piq()
    if attempt_id is not None:
        att = get_attempt(attempt_id)
        if not att:
            return "Attempt not found."
        ev = att.get("evaluation") or {}
        lines = [
            f"# SSB {att['test_type']} Attempt #{att['id']} — {att['deck_name'] or att['deck_id']}",
            f"- **Candidate:** {cfg.get('candidate_name', 'Candidate')} | **Entry:** {cfg.get('entry', 'SSC (Tech)-68')} | **Board:** {cfg.get('board', 'SCN Jalandhar')}",
            f"- **Date:** {att['created_at'][:19].replace('T', ' ')} UTC | **Mode:** {att['mode']} | **Engine:** {att['evaluator_engine']}",
            f"- **Score:** {att['overall_score']}/10 | **Verdict:** {att['verdict']}",
            f"- **Completion:** {att['attempted_items']}/{att['total_items']} items | **Time:** {att['duration_actual_sec']}s (planned {att['duration_planned_sec']}s)",
            "",
            "## 15 OLQ Scores (This Attempt)",
            ", ".join(f"{k}: {v}" for k, v in (att.get("olq_scores") or {}).items()),
            "",
            "## Observed Strengths",
            *[f"- {s}" for s in (ev.get("strengths") or [])],
            "",
            "## Areas to Improve / Red Flags",
            *[f"- {s}" for s in (ev.get("areas_to_improve") or [])],
            "",
            "## Candidate Response (Submitted / OCR Text)",
            "```text",
            att.get("submitted_text", "")[:4000],
            "```",
        ]
        fb = ev.get("item_feedback") or []
        if fb:
            lines.append("")
            lines.append("## Item-by-Item Feedback (Top Items)")
            for it in fb[:25]:
                lines.append(f"- **{it.get('item')}** [{it.get('status')}]: Wrote: _{it.get('user_response')}_ | Model: _{it.get('expected')}_ ({it.get('note')})")
        lines.extend(["", "---", "Please review my SSB response above as a DIPR Psychologist/GTO/IO, point out subtle OLQ gaps, and show me how to rewrite weak items."])
        return "\n".join(lines)

    summary = get_progress_summary()
    attempts = list_attempts(limit=15)
    j = summary.get("readiness_judgment", {})
    lines = [
        "# SSB Command Prep — Candidate Progress Dossier",
        f"- **Candidate:** {cfg.get('candidate_name', 'Candidate')} | **Entry:** {cfg.get('entry', 'SSC (Tech)-68 (Apr 2027)')} | **Board:** {cfg.get('board', 'Selection Centre North, Jalandhar')}",
        f"- **Total Timed Runs:** {summary['total_attempts']} ({summary['total_practice_minutes']} mins total)",
        f"- **Mean Assessor Score:** {summary['average_score']}/10 | **Avg Speed Completion:** {summary['completion_rate']}%",
        f"- **Readiness Verdict:** {j.get('status')} — {j.get('summary')}",
        f"- **Recommended Next Drill:** {j.get('recommended_next_drill')}",
        "",
        "## Factor I–IV Averages",
        *[f"- **{fn}:** {fv}/10" for fn, fv in (summary.get("factor_averages") or {}).items()],
        "",
        "## 15 Officer-Like Qualities (OLQs)",
        ", ".join(f"{k}: {v}" for k, v in (summary.get("olq_averages") or {}).items()),
        "",
        "## Module-by-Module Performance",
    ]
    for tt, d in (summary.get("by_test_type") or {}).items():
        lines.append(f"- **{tt}:** {d['count']} runs | Avg {d['avg_score']}/10 | Best {d['best_score']}/10 | Latest {d['latest_score']}/10 | Speed Completion {d['avg_completion_pct']}%")
    if attempts:
        lines.append("")
        lines.append("## Recent Sessions & Key Feedback")
        for a in attempts[:8]:
            ev = a.get("evaluation") or {}
            imp = "; ".join((ev.get("areas_to_improve") or [])[:2])
            lines.append(f"- **#{a['id']} {a['test_type']} ({a['deck_name'] or a['deck_id']})** [{a['created_at'][:10]}]: **{a['overall_score']}/10** ({a['attempted_items']}/{a['total_items']}) — _{a['verdict']}_. Improve: {imp or 'N/A'}")
    if piq.get("grad_stream") or piq.get("hobbies"):
        lines.extend(["", "## PIQ Snapshot", f"- Stream: {piq.get('grad_stream')} ({piq.get('grad_pct')}) | Hobbies: {piq.get('hobbies')} | Weaknesses: {piq.get('weaknesses')}"])
    lines.extend(["", "---", "Based on this progress report, analyze my weakest OLQs, spot Manasa-Vacha-Karmana gaps, and give me a targeted training plan for my upcoming SSC (Tech)-68 SSB."])
    return "\n".join(lines)
