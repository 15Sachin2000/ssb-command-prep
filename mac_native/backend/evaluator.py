"""OCR + Dual-Mode SSB AI Evaluation Engine (Gemini Multimodal + Local DIPR Rubric)."""
from __future__ import annotations

import base64
import json
import mimetypes
import os
import re
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

from backend.db import OLQ_CODES, get_piq, load_config

BASE_DIR = Path("/Users/sachinkanyal/.gemini/antigravity/scratch/ssb-command-prep")
OCR_BIN = BASE_DIR / "bin" / "ocr_tool"
MAT_DIR = BASE_DIR / "data" / "materials"

# Lexicons for local SSB Psychological Rubric Analysis
ACTION_VERBS = {
    "organized", "planned", "coordinated", "led", "initiated", "helped", "rescued",
    "informed", "arranged", "mobilized", "persuaded", "resolved", "guided", "trained",
    "executed", "completed", "assisted", "convinced", "motivated", "managed", "built",
    "designed", "prepared", "discussed", "delegated", "checked", "secured", "rushed",
    "applied", "ensured", "achieved", "overcame", "encouraged", "volunteered", "inspected",
}

PLANNING_WORDS = {
    "plan", "planned", "schedule", "team", "divide", "divided", "allocate", "priority",
    "prioritized", "step", "strategy", "method", "survey", "budget", "resource", "timeline",
    "route", "system", "organize", "organized", "delegated", "briefed",
}

SOCIAL_WORDS = {
    "friends", "villagers", "team", "group", "community", "parents", "colleagues",
    "neighbors", "neighbours", "together", "cooperation", "cooperated", "counselled",
    "supported", "united", "consensus", "committee", "students", "juniors", "seniors",
}

COURAGE_WORDS = {
    "calm", "bravely", "courage", "bold", "immediately", "quick", "quickly", "first aid",
    "hospital", "police", "fire", "rescue", "saved", "evacuated", "alerted", "confronted",
    "determined", "persevered", "persistent", "steady", "decisive",
}

NEGATIVE_RED_FLAGS = {
    "failed", "failure", "helpless", "hopeless", "impossible", "died", "suicide", "depressed",
    "afraid", "scared", "panic", "panicked", "ran away", "fled", "ignored", "useless",
    "worthless", "hate", "hated", "crying", "cried", "despair", "quarrel", "revenge",
    "cheat", "bribe", "escaped", "alone", "nobody", "never", "cannot", "can't",
}

CLICHE_WEAKNESSES = {"perfectionist", "workaholic", "too honest", "trust everyone", "no weakness"}


def run_ocr(file_paths: list[str]) -> dict:
    """Invoke compiled Apple Vision OCR binary on uploaded paper photos/PDFs."""
    valid = [p for p in file_paths if Path(p).exists()]
    if not valid:
        return {"combinedText": "", "averageConfidence": 0.0, "files": [], "error": "No valid files"}
    if not OCR_BIN.exists():
        return {"combinedText": "", "averageConfidence": 0.0, "files": [], "error": "OCR binary missing"}
    try:
        res = subprocess.run(
            [str(OCR_BIN), *valid],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if res.returncode == 0 and res.stdout.strip():
            return json.loads(res.stdout)
        return {"combinedText": "", "averageConfidence": 0.0, "files": [], "error": res.stderr or "OCR failed"}
    except Exception as exc:
        return {"combinedText": "", "averageConfidence": 0.0, "files": [], "error": str(exc)}


def _load_wat_ebook_map() -> dict:
    p = MAT_DIR / "wat_decks.json"
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text())
        return {e["word"].upper(): e["examples_raw"] for e in data.get("ebook_samples", [])}
    except Exception:
        return {}


def _guess_verdict(score: float) -> str:
    if score >= 8.0:
        return "Recommended Standard — Strong OLQ Projection"
    if score >= 6.8:
        return "Above Average — Minor Sharpening Needed"
    if score >= 5.5:
        return "Borderline — Clarify Structure & Action"
    return "Below Standard — High-Priority Improvement Needed"


def _clamp(val: float, lo: float = 1.0, hi: float = 10.0) -> float:
    return round(max(lo, min(hi, val)), 1)


def _tokenize_words(text: str) -> list[str]:
    return re.findall(r"[a-zA-Z']+", text.lower())


def _parse_numbered_lines(text: str) -> list[tuple[int | None, str]]:
    """Parse numbered lines (1. ..., 2) ...) or fallback to non-empty lines."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    parsed = []
    for ln in lines:
        m = re.match(r"^(\d{1,3})\s*[\.\)\:\-]\s*(.+)$", ln)
        if m:
            parsed.append((int(m.group(1)), m.group(2).strip()))
        else:
            parsed.append((None, ln))
    return parsed


def _build_olq_map(base: float, deltas: dict[str, float]) -> dict[str, float]:
    out = {}
    for code in OLQ_CODES:
        out[code] = _clamp(base + deltas.get(code, 0.0))
    return out


def evaluate_oir(prompt_payload: dict, answers_map: dict, actual_sec: int) -> dict:
    questions = prompt_payload.get("questions", [])
    total = len(questions)
    correct = 0
    attempted = 0
    item_feedback = []
    for q in questions:
        qnum = str(q["num"])
        user_ans = (answers_map.get(qnum) or "").strip().lower()
        gold = (q.get("answer") or "").strip().lower()
        if user_ans:
            attempted += 1
        is_ok = bool(user_ans) and (user_ans == gold)
        if is_ok:
            correct += 1
        item_feedback.append({
            "item": f"Q{q['num']}: {q['prompt'][:90]}",
            "user_response": user_ans or "(Skipped)",
            "expected": f"{gold} — {q.get('options', {}).get(gold, '')}".strip(" —"),
            "status": "correct" if is_ok else ("skipped" if not user_ans else "wrong"),
            "note": q.get("solution", ""),
        })

    pct = (correct / total * 100.0) if total else 0.0
    if pct >= 90:
        grade = "OIR 1 (Top Bracket)"
    elif pct >= 78:
        grade = "OIR 2 (Safe Screening)"
    elif pct >= 65:
        grade = "OIR 3 (Borderline — Depends heavily on PPDT)"
    elif pct >= 50:
        grade = "OIR 4 (Risk Zone)"
    else:
        grade = "OIR 5 (High Elimination Risk)"

    score_10 = _clamp(pct / 10.0)
    sec_per_q = round(actual_sec / max(1, total), 1)
    olq_scores = _build_olq_map(
        score_10,
        {"EI": 0.4 if pct >= 80 else -0.3, "RA": 0.6 if pct >= 80 else -0.4, "SD": 0.4 if sec_per_q <= 35 else -0.5},
    )
    return {
        "evaluator_engine": "oir-exact-grader",
        "overall_score": score_10,
        "verdict": f"{grade} ({correct}/{total} • {pct:.1f}%)",
        "attempted_items": attempted,
        "olq_scores": olq_scores,
        "metrics": {
            "accuracy_pct": round(pct, 1),
            "correct": correct,
            "total": total,
            "attempted": attempted,
            "sec_per_question": sec_per_q,
            "oir_grade": grade,
        },
        "strengths": [
            f"Achieved {correct}/{total} ({pct:.1f}%) accuracy at {sec_per_q}s/question.",
            "Zero negative marking exploited well." if attempted == total else f"Attempted {attempted}/{total} questions.",
        ],
        "areas_to_improve": [
            "Aim for 100% attempts (no negative marking in OIR — use the 3-look method from your Screening material)." if attempted < total else "Maintain full attempt rate.",
            "Target <25-30 seconds per question to reliably secure OIR 1/2." if sec_per_q > 32 else "Speed is within OIR 1/2 target window.",
        ],
        "item_feedback": item_feedback[:40],
        "next_drill": "Practice another OIR Verbal/Non-Verbal booklet using the 3-look strategy (Easy -> Moderate -> Guess remaining)." if pct < 85 else "Strong OIR score! Focus next on PPDT 30s perception + 4-min story + 1-min narration.",
    }


def _evaluate_story_local(test_type: str, prompt_payload: dict, text: str, planned_sec: int, actual_sec: int) -> dict:
    """Evaluate TAT or PPDT story using DIPR Psychologist criteria."""
    words = _tokenize_words(text)
    wc = len(words)
    word_set = set(words)

    action_hits = sorted(word_set & ACTION_VERBS)
    plan_hits = sorted(word_set & PLANNING_WORDS)
    social_hits = sorted(word_set & SOCIAL_WORDS)
    courage_hits = sorted(word_set & COURAGE_WORDS)
    neg_hits = sorted(word_set & NEGATIVE_RED_FLAGS)

    # Check Past-Present-Future structure signals
    low = text.lower()
    has_named_hero = bool(re.search(r"\b[A-Z][a-z]{2,15}\b", text))
    has_past_cue = any(k in low for k in ["was ", "were ", "had ", "noticed", "saw", "heard", "during", "while", "being a", "studying", "working"])
    has_action_cue = len(action_hits) >= 2
    has_future_outcome = any(k in low for k in ["successfully", "finally", "eventually", "thanked", "appreciated", "recovered", "achieved", "won", "completed", "resolved", "saved", "promoted", "lauded"])

    # PPDT box check
    box_info = prompt_payload.get("ppdt_box") or {}
    box_complete = all(str(box_info.get(k, "")).strip() for k in ["characters", "action"]) if test_type == "PPDT" else True

    # Score calculation (0-10)
    score = 4.5
    if 80 <= wc <= 155:
        score += 1.4
    elif 55 <= wc < 80 or 155 < wc <= 210:
        score += 0.8
    elif wc < 35:
        score -= 1.5

    if has_named_hero:
        score += 0.5
    if has_past_cue:
        score += 0.5
    if has_action_cue:
        score += min(1.4, len(action_hits) * 0.3)
    if plan_hits:
        score += min(0.8, len(plan_hits) * 0.25)
    if social_hits:
        score += min(0.6, len(social_hits) * 0.25)
    if has_future_outcome:
        score += 0.8
    if neg_hits:
        score -= min(2.0, len(neg_hits) * 0.5)
    if test_type == "PPDT" and not box_complete:
        score -= 0.4

    # Check if multi-slide TAT
    slides_count = max(1, int(prompt_payload.get("slide_count", 1)))
    if slides_count > 1:
        # Expect multiple stories separated by blank lines or markers
        story_chunks = [c.strip() for c in re.split(r"(?:^|\n)(?:story\s*\d+|slide\s*\d+|#+\s*\d+|\d+[\.\)]\s*\n)", text, flags=re.I) if len(c.strip()) > 25]
        attempted_items = max(1, min(slides_count, len(story_chunks) if story_chunks else (1 if wc > 20 else 0)))
        comp_ratio = attempted_items / slides_count
        if comp_ratio < 0.7:
            score -= 1.2
    else:
        attempted_items = 1 if wc >= 20 else 0

    score = _clamp(score)
    deltas = {
        "EI": 0.4 if plan_hits else -0.3,
        "RA": 0.3 if has_past_cue and has_future_outcome else -0.4,
        "OA": 0.6 if len(plan_hits) >= 2 else -0.2,
        "PE": 0.5 if 80 <= wc <= 150 else -0.4,
        "SA": 0.4 if social_hits else -0.2,
        "CO": 0.5 if social_hits else -0.2,
        "SR": 0.5 if action_hits else -0.3,
        "IN": 0.6 if len(action_hits) >= 3 else -0.3,
        "SC": 0.4 if has_future_outcome else -0.2,
        "SD": 0.4 if actual_sec <= planned_sec + 15 else -0.4,
        "IG": 0.3 if any(w in word_set for w in ["convinced", "motivated", "guided", "led", "mobilized"]) else -0.2,
        "LI": -0.6 if len(neg_hits) >= 2 else 0.3,
        "DE": 0.4 if has_future_outcome else -0.2,
        "CU": 0.5 if courage_hits else 0.0,
        "ST": 0.3 if attempted_items == slides_count else -0.4,
    }

    strengths = []
    if 80 <= wc <= 155:
        strengths.append(f"Ideal story length ({wc} words) for a 4-minute SSB writing window.")
    if has_named_hero:
        strengths.append("Clear central character/protagonist introduced.")
    if action_hits:
        strengths.append(f"Strong action-oriented vocabulary detected: {', '.join(action_hits[:6])}.")
    if plan_hits:
        strengths.append(f"Planning & organizing cues present: {', '.join(plan_hits[:5])}.")
    if has_future_outcome:
        strengths.append("Story reaches a constructive, optimistic resolution.")
    if not strengths:
        strengths.append("Completed submission within test workflow.")

    improve = []
    if wc < 75:
        improve.append(f"Story is brief ({wc} words). Target 95-130 words (11-14 handwritten lines) covering Past -> Action -> Outcome.")
    elif wc > 175 and slides_count == 1:
        improve.append(f"Story is lengthy ({wc} words). In real 4-min TAT/PPDT, overly long stories risk incomplete endings.")
    if not has_past_cue:
        improve.append("Clarify 'What led to the situation' in the opening 1-2 lines instead of jumping abruptly into the middle.")
    if len(action_hits) < 3:
        improve.append("Show concrete step-by-step execution by the Hero (who did what, how resources/people were mobilized) rather than vague wishes.")
    if not social_hits:
        improve.append("Involve peers/community/authorities where realistic to reflect Cooperation (CO) & Influencing Ability (IG).")
    if not has_future_outcome:
        improve.append("End with a realistic, positive outcome showing the problem resolved or milestone achieved.")
    if neg_hits:
        improve.append(f"Watch negative/passive framing ({', '.join(neg_hits[:5])}). Ensure the Hero handles adversity constructively rather than dwelling on despair.")
    if test_type == "PPDT" and not box_complete:
        improve.append("Always fill the PPDT Box (Characters, Age, Sex, Mood + Action line) in the first 30-45 sec before writing the story.")

    return {
        "evaluator_engine": "local-ssb-rubric",
        "overall_score": score,
        "verdict": _guess_verdict(score),
        "attempted_items": attempted_items,
        "olq_scores": _build_olq_map(score, deltas),
        "metrics": {
            "word_count": wc,
            "action_verbs_count": len(action_hits),
            "planning_cues": len(plan_hits),
            "social_cues": len(social_hits),
            "negative_flags": len(neg_hits),
            "has_past_present_future": has_past_cue and has_action_cue and has_future_outcome,
            "time_taken_sec": actual_sec,
        },
        "strengths": strengths,
        "areas_to_improve": improve,
        "item_feedback": [
            {
                "item": f"{test_type} Story Structure Audit",
                "user_response": text[:380] + ("..." if len(text) > 380 else ""),
                "expected": "1) Hero age/role + Past trigger (2 lines) -> 2) Concrete Hero actions & team coordination (6-8 lines) -> 3) Positive realistic outcome (2 lines).",
                "status": "strong" if score >= 7.0 else "needs_work",
                "note": f"Hero={has_named_hero}, Past={has_past_cue}, ActionVerbs={len(action_hits)}, PositiveOutcome={has_future_outcome}",
            }
        ],
        "next_drill": "Do a 3-picture TAT rapid drill focusing on writing 2 lines of Past, 6 lines of concrete Organising Actions, and 2 lines of Outcome within 4:00 min each.",
    }


def _evaluate_wat_local(prompt_payload: dict, text: str, actual_sec: int) -> dict:
    words_shown = [w.upper() for w in prompt_payload.get("words", [])]
    total = len(words_shown) or 1
    parsed = _parse_numbered_lines(text)
    ebook_map = _load_wat_ebook_map()

    # Align responses either by explicit number or sequentially
    resp_by_idx: dict[int, str] = {}
    seq = 1
    for num, sent in parsed:
        if num is not None and 1 <= num <= total:
            resp_by_idx[num] = sent
        else:
            while seq in resp_by_idx and seq <= total:
                seq += 1
            if seq <= total:
                resp_by_idx[seq] = sent
                seq += 1

    attempted = len(resp_by_idx)
    comp_pct = (attempted / total) * 100.0

    word_used_count = 0
    positive_count = 0
    negative_count = 0
    self_pronoun_count = 0
    lengths = []
    item_feedback = []

    for idx, target in enumerate(words_shown, start=1):
        sent = resp_by_idx.get(idx, "").strip()
        if not sent:
            item_feedback.append({
                "item": f"{idx}. {target}",
                "user_response": "(Blank / Missed)",
                "expected": ebook_map.get(target, f"Write a short constructive truth/action sentence using '{target}' (6-10 words)."),
                "status": "skipped",
                "note": "Never leave a WAT word blank; train 15s automatic reflex.",
            })
            continue

        toks = _tokenize_words(sent)
        lengths.append(len(toks))
        tset = set(toks)
        stem = target.lower()[:4]
        used_target = (target.lower() in sent.lower()) or (len(stem) >= 4 and any(tok.startswith(stem) for tok in toks))
        if used_target:
            word_used_count += 1

        has_neg = bool(tset & NEGATIVE_RED_FLAGS) or any(p in sent.lower() for p in ["not ", "never ", "shouldn't", "don't ", "no one"])
        has_pos = bool(tset & (ACTION_VERBS | PLANNING_WORDS | COURAGE_WORDS)) or not has_neg
        if has_neg:
            negative_count += 1
        elif has_pos:
            positive_count += 1

        if tset & {"i", "me", "my", "mine", "myself"}:
            self_pronoun_count += 1

        status = "strong"
        notes = []
        if not used_target:
            status = "needs_work"
            notes.append(f"Target word '{target}' missing or altered.")
        if has_neg:
            status = "needs_work"
            notes.append("Avoid negative/defeatist/commanding 'should not' phrasing; express constructive action or universal truth.")
        if len(toks) < 4:
            status = "needs_work"
            notes.append("Too brief/fragmented — aim for a complete 5-10 word meaningful sentence.")
        elif len(toks) > 15:
            notes.append("Slightly long for 15s pacing; keep crisp (6-11 words).")
        if tset & {"i", "me", "my"}:
            notes.append("Tip: Prefer universal/observational framing over 'I/my' where natural.")

        item_feedback.append({
            "item": f"{idx}. {target}",
            "user_response": sent,
            "expected": ebook_map.get(target, f"Example: Constructive officer-like sentence incorporating {target}."),
            "status": status,
            "note": " ".join(notes) if notes else "Crisp, spontaneous, positive projection.",
        })

    avg_len = round(sum(lengths) / len(lengths), 1) if lengths else 0.0
    pos_ratio = (positive_count / max(1, attempted)) * 100.0
    self_ratio = (self_pronoun_count / max(1, attempted)) * 100.0

    score = 3.5
    score += min(3.0, (comp_pct / 100.0) * 3.0)
    score += min(2.0, (pos_ratio / 100.0) * 2.0)
    score += min(1.0, (word_used_count / max(1, attempted)) * 1.0)
    if self_ratio > 40:
        score -= 0.7
    if avg_len < 4.5 or avg_len > 14:
        score -= 0.5
    score = _clamp(score)

    olq_scores = _build_olq_map(
        score,
        {
            "SD": 0.7 if comp_pct >= 92 else -0.8,
            "PE": 0.5 if 5 <= avg_len <= 11 else -0.4,
            "LI": 0.5 if pos_ratio >= 80 else -0.6,
            "SC": 0.4 if comp_pct >= 90 and pos_ratio >= 75 else -0.3,
            "ST": 0.4 if total >= 45 and comp_pct >= 90 else 0.0,
        },
    )

    strengths = []
    if comp_pct >= 90:
        strengths.append(f"Excellent 15-second reflex speed: attempted {attempted}/{total} words ({comp_pct:.0f}%).")
    if pos_ratio >= 75:
        strengths.append(f"Strong constructive mindset: {pos_ratio:.0f}% positive/actionable associations.")
    if 5 <= avg_len <= 11:
        strengths.append(f"Ideal sentence crispness (avg {avg_len} words/sentence).")
    if not strengths:
        strengths.append(f"Submitted {attempted}/{total} WAT responses.")

    improve = []
    if comp_pct < 90:
        improve.append(f"Completed {attempted}/{total} ({comp_pct:.0f}%). In real SSB, missed WAT words leave gaps in your profile — keep sentences 5-8 words so you never fall behind the 15s clock.")
    if pos_ratio < 75:
        improve.append("Reduce negative/fear/preachy phrasing ('must not', 'cannot', 'afraid'). Convert negative trigger words (e.g., FAILURE, FEAR, DELAY) into constructive truths.")
    if self_ratio > 35:
        improve.append(f"{self_ratio:.0f}% sentences used 'I/me/my'. Balance with objective facts, social observations, and universal principles.")
    if word_used_count < attempted:
        improve.append(f"Ensure the exact stimulus word appears clearly in every sentence ({word_used_count}/{attempted} matched).")

    return {
        "evaluator_engine": "local-ssb-rubric",
        "overall_score": score,
        "verdict": _guess_verdict(score),
        "attempted_items": attempted,
        "olq_scores": olq_scores,
        "metrics": {
            "completion_pct": round(comp_pct, 1),
            "attempted": attempted,
            "total_words": total,
            "positivity_pct": round(pos_ratio, 1),
            "avg_sentence_words": avg_len,
            "first_person_pct": round(self_ratio, 1),
            "time_taken_sec": actual_sec,
        },
        "strengths": strengths,
        "areas_to_improve": improve or ["Keep practicing full 60-word sets at 15s intervals to lock in spontaneous quality."],
        "item_feedback": item_feedback[:60],
        "next_drill": "Practice a 60-word WAT deck from your WAT BOOK / WAT 1-1 set with strict 15-second auto-advance and aim for 58+ crisp, non-preachy sentences.",
    }


def _evaluate_srt_local(prompt_payload: dict, text: str, actual_sec: int) -> dict:
    situations = prompt_payload.get("situations", [])
    total = len(situations) or 1
    parsed = _parse_numbered_lines(text)

    resp_by_idx: dict[int, str] = {}
    seq = 1
    for num, sent in parsed:
        if num is not None and 1 <= num <= total:
            resp_by_idx[num] = sent
        else:
            while seq in resp_by_idx and seq <= total:
                seq += 1
            if seq <= total:
                resp_by_idx[seq] = sent
                seq += 1

    attempted = len(resp_by_idx)
    comp_pct = (attempted / total) * 100.0
    practical_count = 0
    incomplete_count = 0
    item_feedback = []

    for idx, sit in enumerate(situations, start=1):
        sit_text = sit.get("text", str(sit)) if isinstance(sit, dict) else str(sit)
        ans = resp_by_idx.get(idx, "").strip()
        if not ans:
            item_feedback.append({
                "item": f"{idx}. {sit_text[:110]}",
                "user_response": "(Skipped)",
                "expected": "Take immediate practical action -> resolve root cause -> complete original obligation.",
                "status": "skipped",
                "note": "Aim for ~25-30 sec per situation to finish 55-60/60.",
            })
            continue

        toks = _tokenize_words(ans)
        tset = set(toks)
        has_action = bool(tset & (ACTION_VERBS | PLANNING_WORDS | COURAGE_WORDS))
        has_neg = bool(tset & NEGATIVE_RED_FLAGS)
        too_short = len(toks) < 4

        if has_action and not has_neg and not too_short:
            practical_count += 1
            status = "strong"
            note = "Practical, decisive, action-complete reaction."
        else:
            status = "needs_work"
            if too_short:
                incomplete_count += 1
                note = "Reaction too brief — specify exact action steps and closure."
            elif has_neg:
                note = "Avoid avoidance/helplessness; show calm command and logical resolution."
            else:
                note = "Include concrete action verbs showing how you solved the crisis AND resumed your duty."

        item_feedback.append({
            "item": f"{idx}. {sit_text[:110]}",
            "user_response": ans,
            "expected": "Immediate stabilization + informing/coordinating authorities or peers + completing own responsibility.",
            "status": status,
            "note": note,
        })

    prac_pct = (practical_count / max(1, attempted)) * 100.0
    score = _clamp(3.2 + (comp_pct / 100.0) * 3.4 + (prac_pct / 100.0) * 3.2 - (incomplete_count * 0.15))

    olq_scores = _build_olq_map(
        score,
        {
            "SD": 0.7 if comp_pct >= 88 else -0.7,
            "EI": 0.5 if prac_pct >= 75 else -0.4,
            "SR": 0.5 if prac_pct >= 75 else -0.3,
            "CU": 0.4 if prac_pct >= 70 else -0.2,
            "ST": 0.4 if total >= 45 and comp_pct >= 85 else -0.3,
        },
    )

    strengths = []
    if comp_pct >= 85:
        strengths.append(f"High SRT endurance: tackled {attempted}/{total} situations ({comp_pct:.0f}%).")
    if prac_pct >= 75:
        strengths.append(f"Strong practical execution in {prac_pct:.0f}% of attempted situations.")
    if not strengths:
        strengths.append(f"Attempted {attempted}/{total} situations in {actual_sec // 60}m {actual_sec % 60}s.")

    improve = []
    if comp_pct < 85:
        improve.append(f"Completion was {attempted}/{total} ({comp_pct:.0f}%). Target at least 52-60/60 in 30 minutes using crisp 1-2 line telegraphic action steps.")
    if prac_pct < 75:
        improve.append("Make reactions complete: don't just 'help' vaguely — state WHO you called, WHAT first aid/action you took, and HOW you still met your own commitment.")
    if incomplete_count:
        improve.append(f"{incomplete_count} reactions were under 4 words; avoid single-phrase answers like 'ignored it' or 'called police'.")

    return {
        "evaluator_engine": "local-ssb-rubric",
        "overall_score": score,
        "verdict": _guess_verdict(score),
        "attempted_items": attempted,
        "olq_scores": olq_scores,
        "metrics": {
            "completion_pct": round(comp_pct, 1),
            "attempted": attempted,
            "total_situations": total,
            "practical_action_pct": round(prac_pct, 1),
            "time_taken_sec": actual_sec,
        },
        "strengths": strengths,
        "areas_to_improve": improve or ["Great pace and practicality! Cross-check consistency with your TAT & PIQ profile."],
        "item_feedback": item_feedback[:60],
        "next_drill": "Practice SRT-2 or SRT-3 under full 30-min clock aiming for 55+ complete reactions.",
    }


def _evaluate_sdt_or_general_local(test_type: str, prompt_payload: dict, text: str, actual_sec: int) -> dict:
    low = text.lower()
    words = _tokenize_words(text)
    wc = len(words)
    word_set = set(words)

    if test_type == "SDT":
        perspectives = {
            "Parents": any(k in low for k in ["parent", "father", "mother", "family"]),
            "Teachers / Superiors": any(k in low for k in ["teacher", "professor", "mentor", "boss", "senior", "faculty"]),
            "Friends / Peers": any(k in low for k in ["friend", "peer", "classmate", "colleague"]),
            "Self Opinion": any(k in low for k in ["myself", "i think", "strength", "weakness", "my opinion"]),
            "Future / Improvement": any(k in low for k in ["improve", "become", "goal", "future", "aspire", "work on"]),
        }
        covered = sum(1 for v in perspectives.values() if v)
        cliches = [c for c in CLICHE_WEAKNESSES if c in low]
        score = _clamp(4.0 + covered * 0.9 + (0.8 if wc >= 150 else 0.0) - len(cliches) * 0.8)
        attempted = covered
        improve = []
        missing_p = [k for k, v in perspectives.items() if not v]
        if missing_p:
            improve.append(f"Missing SDT viewpoint(s): {', '.join(missing_p)}. All 5 paragraphs are mandatory in 15 min.")
        if cliches:
            improve.append(f"Avoid cliché humble-brag weaknesses ({', '.join(cliches)}). State genuine workable habits (e.g., over-committing time, public-speaking polish) and how you are improving them.")
        if wc < 130:
            improve.append(f"Only {wc} words written. Aim for 180-260 words across 5 concise paragraphs in 15 minutes.")
        olqs = _build_olq_map(score, {"PE": 0.5 if wc >= 150 else -0.5, "SA": 0.4 if covered == 5 else -0.4, "SC": 0.4 if not cliches else -0.5})
        return {
            "evaluator_engine": "local-ssb-rubric",
            "overall_score": score,
            "verdict": _guess_verdict(score),
            "attempted_items": attempted,
            "olq_scores": olqs,
            "metrics": {"word_count": wc, "perspectives_covered": f"{covered}/5", "cliches_detected": len(cliches), "time_taken_sec": actual_sec},
            "strengths": [f"Covered {covered}/5 SDT perspectives ({wc} words)."] + (["Authentic non-cliché self-appraisal."] if not cliches else []),
            "areas_to_improve": improve or ["Ensure your SDT aligns tightly with your PIQ form and TAT/WAT personality traits."],
            "item_feedback": [{"item": k, "user_response": "Covered" if v else "Missing", "expected": "2-4 honest sentences backed by real habits", "status": "strong" if v else "skipped", "note": ""} for k, v in perspectives.items()],
            "next_drill": "Cross-check your SDT strengths/weaknesses against your PIQ form before Personal Interview practice.",
        }

    # GPE / LECTURETTE / PI
    action_hits = sorted(word_set & (ACTION_VERBS | PLANNING_WORDS | COURAGE_WORDS))
    has_structure = wc >= 70 and len(action_hits) >= 2
    score = _clamp(4.8 + min(2.5, wc / 45.0) + min(1.8, len(action_hits) * 0.35))
    olqs = _build_olq_map(score, {"PE": 0.5 if wc >= 90 else -0.3, "OA": 0.5 if test_type == "GPE" and len(action_hits) >= 3 else 0.0, "SC": 0.4 if has_structure else -0.3})
    return {
        "evaluator_engine": "local-ssb-rubric",
        "overall_score": score,
        "verdict": _guess_verdict(score),
        "attempted_items": 1 if wc >= 15 else 0,
        "olq_scores": olqs,
        "metrics": {"word_count": wc, "action_planning_cues": len(action_hits), "time_taken_sec": actual_sec},
        "strengths": [f"Clear structured response ({wc} words) with {len(action_hits)} planning/action markers."],
        "areas_to_improve": [
            "For GPE: explicitly mention Time, Distance, Priorities (Life > Major Hazard > Minor), Group Splitting, and Regrouping time." if test_type == "GPE" else "Use crisp Intro -> 3 Core Points/Data -> Balanced Way Forward structure."
        ],
        "item_feedback": [{"item": f"{test_type} Assessment", "user_response": text[:350], "expected": "Structured, practical, officer-like delivery", "status": "strong" if score >= 7.0 else "needs_work", "note": f"Action/Plan keywords: {', '.join(action_hits[:8]) or 'Few detected'}"}],
        "next_drill": "Practice another timed Lecturette card (3m prep + 3m speech) or GPE scenario.",
    }


def _call_gemini_multimodal(
    test_type: str,
    prompt_payload: dict,
    submitted_text: str,
    uploaded_files: list[str],
    planned_sec: int,
    actual_sec: int,
    api_key: str,
    model: str,
) -> tuple[dict | None, str | None]:
    """Call Gemini multimodal API to judge handwritten paper photos + all stimulus images + PIQ context."""
    parts = []

    # Attach all stimulus images (handles single PPDT/TAT image AND multi-slide TAT slide_images)
    stim_paths = []
    if prompt_payload.get("slide_images"):
        stim_paths.extend(prompt_payload["slide_images"][:11])
    elif prompt_payload.get("image_path"):
        stim_paths.append(prompt_payload["image_path"])

    for idx, stim_rel in enumerate(stim_paths, start=1):
        if not stim_rel:
            continue
        stim_abs = BASE_DIR / "data" / "materials" / str(stim_rel).lstrip("/")
        if stim_abs.exists() and stim_abs.stat().st_size < 4_000_000:
            mime, _ = mimetypes.guess_type(str(stim_abs))
            parts.append({"text": f"STIMULUS PICTURE #{idx} SHOWN TO CANDIDATE:"})
            parts.append({
                "inline_data": {
                    "mime_type": mime or "image/jpeg",
                    "data": base64.b64encode(stim_abs.read_bytes()).decode("ascii"),
                }
            })

    # Attach user's handwritten answer sheet image(s)
    for fpath in uploaded_files[:6]:
        p = Path(fpath)
        if p.exists() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp", ".heic"} and p.stat().st_size < 6_000_000:
            mime, _ = mimetypes.guess_type(str(p))
            parts.append({"text": f"CANDIDATE HANDWRITTEN PAPER SHEET ({p.name}):"})
            parts.append({
                "inline_data": {
                    "mime_type": mime or "image/jpeg",
                    "data": base64.b64encode(p.read_bytes()).decode("ascii"),
                }
            })

    piq_context = get_piq()
    system_prompt = f"""You are a Senior DIPR-trained Indian Armed Forces SSB Psychologist / GTO / Interviewing Officer evaluating a candidate for SSC (Tech)-68 (Selection Centre North, Jalandhar).
Test Type: {test_type}
Planned Time: {planned_sec}s | Actual Time Used: {actual_sec}s
Candidate PIQ Context (check Manasa-Vacha-Karmana consistency against this!): {json.dumps(piq_context)[:1500]}
Test Prompt Payload: {json.dumps(prompt_payload)[:7000]}
Candidate Typed / OCR-Extracted Answer Text:
\"\"\"
{submitted_text[:15000]}
\"\"\"

Evaluate strictly on the 15 Officer-Like Qualities (OLQs):
Factor I: EI (Effective Intelligence), RA (Reasoning Ability), OA (Organising Ability), PE (Power of Expression)
Factor II: SA (Social Adaptability), CO (Cooperation), SR (Sense of Responsibility)
Factor III: IN (Initiative), SC (Self-Confidence), SD (Speed of Decision), IG (Ability to Influence Group), LI (Liveliness)
Factor IV: DE (Determination), CU (Courage), ST (Stamina)

Also verify:
- For TAT/PPDT: Does the story genuinely fit the attached stimulus picture(s)? Is there a realistic Hero, Past-Present-Future structure, and genuine non-cliché action?
- For WAT/SRT: Check every item for blanks, negative/preachy tone, unrealistic "superhero" reactions, and provide crisp officer-like rewrites.
- For PI/SDT/GD/GPE: Check honesty, PIQ consistency, structured reasoning, and practical prioritization.

Return ONLY valid JSON matching this exact schema:
{{
  "overall_score": <float 1.0 to 10.0>,
  "verdict": "<short judgment e.g. Recommended Standard / Above Average / Borderline / Needs Sharpening>",
  "attempted_items": <int>,
  "olq_scores": {{
    "EI": <float>, "RA": <float>, "OA": <float>, "PE": <float>,
    "SA": <float>, "CO": <float>, "SR": <float>,
    "IN": <float>, "SC": <float>, "SD": <float>, "IG": <float>, "LI": <float>,
    "DE": <float>, "CU": <float>, "ST": <float>
  }},
  "metrics": {{
    "completion_pct": <float>,
    "positivity_and_maturity": "<Low/Moderate/High>",
    "psychological_consistency": "<Manasa-Vacha-Karmana notes>"
  }},
  "strengths": ["<point 1>", "<point 2>", "<point 3>"],
  "areas_to_improve": ["<specific actionable gap 1>", "<gap 2>", "<gap 3>"],
  "item_feedback": [
    {{
      "item": "<word/situation/slide/section>",
      "user_response": "<what candidate wrote>",
      "expected": "<officer-like model rewrite or expectation>",
      "status": "<strong | needs_work | skipped>",
      "note": "<psychologist explanation>"
    }}
  ],
  "next_drill": "<specific next practice instruction>"
}}"""
    parts.append({"text": system_prompt})

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    body = json.dumps({
        "contents": [{"parts": parts}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.25},
    }).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text_out = raw["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_out)
        parsed["evaluator_engine"] = f"gemini-multimodal ({model})"
        return parsed, None
    except urllib.error.HTTPError as he:
        err_msg = he.read().decode("utf-8", errors="ignore")[:300]
        return None, f"Gemini HTTP {he.code}: {err_msg}"
    except Exception as exc:
        return None, f"Gemini error: {exc}"


def evaluate_submission(
    test_type: str,
    prompt_payload: dict,
    submitted_text: str,
    uploaded_files: list[str],
    planned_sec: int,
    actual_sec: int,
    answers_map: dict | None = None,
    force_local: bool = False,
) -> dict:
    """Evaluate any SSB submission using Gemini (if configured) or built-in SSB Rubric Engine."""
    if test_type == "OIR":
        return evaluate_oir(prompt_payload, answers_map or {}, actual_sec)

    cfg = load_config()
    api_key = os.environ.get("GEMINI_API_KEY") or cfg.get("gemini_api_key", "")
    model = cfg.get("gemini_model", "gemini-2.5-flash")
    gemini_err = None

    if api_key and not force_local:
        gem, gemini_err = _call_gemini_multimodal(
            test_type, prompt_payload, submitted_text, uploaded_files,
            planned_sec, actual_sec, api_key, model
        )
        if gem and isinstance(gem.get("overall_score"), (int, float)):
            return gem

    # Local fallback / zero-API-key evaluator
    if test_type in ("PPDT", "TAT"):
        out = _evaluate_story_local(test_type, prompt_payload, submitted_text, planned_sec, actual_sec)
    elif test_type == "WAT":
        out = _evaluate_wat_local(prompt_payload, submitted_text, actual_sec)
    elif test_type == "SRT":
        out = _evaluate_srt_local(prompt_payload, submitted_text, actual_sec)
    else:
        out = _evaluate_sdt_or_general_local(test_type, prompt_payload, submitted_text, actual_sec)

    if gemini_err:
        out["gemini_error"] = gemini_err
    return out
