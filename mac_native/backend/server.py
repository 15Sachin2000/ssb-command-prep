#!/usr/bin/env python3
"""Threaded HTTP Server for SSB Command Prep."""
from __future__ import annotations

import base64
import json
import mimetypes
import re
import sys
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

# Ensure project root is on sys.path
BASE_DIR = Path("/Users/sachinkanyal/.gemini/antigravity/scratch/ssb-command-prep")
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from backend.db import (
    export_progress_markdown,
    get_attempt,
    get_checklist,
    get_piq,
    get_progress_summary,
    init_db,
    list_attempts,
    load_config,
    save_attempt,
    save_config,
    save_piq,
    set_checklist_item,
    update_attempt_evaluation,
)
from backend.evaluator import evaluate_submission, run_ocr

FRONTEND_DIR = BASE_DIR / "frontend"
MAT_DIR = BASE_DIR / "data" / "materials"
UPLOAD_DIR = BASE_DIR / "data" / "uploads"


def _load_json(name: str, default):
    p = MAT_DIR / name
    if p.exists():
        return json.loads(p.read_text())
    return default


class SSBHandler(BaseHTTPRequestHandler):
    server_version = "SSBCommandPrep/1.0"

    def log_message(self, format, *args):
        # Quiet clean logging
        sys.stderr.write(f"[SSB] {self.address_string()} - {format % args}\n")

    def _send_json(self, payload: dict | list, status: int = 200):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _send_file(self, path: Path):
        if not path.exists() or not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return
        mime, _ = mimetypes.guess_type(str(path))
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        # Static frontend
        if path in ("/", "/index.html"):
            return self._send_file(FRONTEND_DIR / "index.html")
        if path in ("/styles.css", "/app.js"):
            return self._send_file(FRONTEND_DIR / path.lstrip("/"))

        # Media routes
        if path.startswith("/media/tat/"):
            fname = Path(path).name
            return self._send_file(MAT_DIR / "tat" / fname)
        if path.startswith("/media/ppdt/"):
            fname = Path(path).name
            return self._send_file(MAT_DIR / "ppdt" / fname)
        if path.startswith("/media/oir_cubes/"):
            fname = Path(path).name
            return self._send_file(MAT_DIR / "oir_cubes" / fname)
        if path.startswith("/uploads/"):
            fname = Path(path).name
            return self._send_file(UPLOAD_DIR / fname)

        # API routes
        if path == "/api/materials":
            return self._send_json({
                "tat": _load_json("tat_manifest.json", []),
                "ppdt": _load_json("ppdt_manifest.json", []),
                "wat": _load_json("wat_decks.json", {"decks": [], "master_words": [], "ebook_samples": []}),
                "srt": _load_json("srt_decks.json", []),
                "oir": _load_json("oir_sets.json", []),
                "lesson_plan": _load_json("lesson_plan.json", []),
                "doctrine": _load_json("ssb_doctrine.json", {}),
            })

        if path == "/api/progress":
            return self._send_json({
                "summary": get_progress_summary(),
                "recent_attempts": list_attempts(limit=30),
            })

        if path == "/api/export_report":
            qs = parse_qs(parsed.query)
            aid = int(qs["attempt_id"][0]) if "attempt_id" in qs else None
            md = export_progress_markdown(aid)
            if "download" in qs:
                raw = md.encode("utf-8")
                fname = f"ssb_attempt_{aid}.md" if aid else "ssb_progress_dossier.md"
                self.send_response(200)
                self.send_header("Content-Type", "text/markdown; charset=utf-8")
                self.send_header("Content-Disposition", f'attachment; filename="{fname}"')
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            return self._send_json({"markdown": md})

        if path == "/api/attempts":
            return self._send_json({"attempts": list_attempts(limit=100)})

        if path.startswith("/api/attempts/"):
            try:
                aid = int(path.split("/")[-1])
            except ValueError:
                return self._send_json({"error": "Invalid ID"}, 400)
            att = get_attempt(aid)
            if not att:
                return self._send_json({"error": "Not found"}, 404)
            return self._send_json({"attempt": att})

        if path == "/api/checklist":
            return self._send_json({"state": get_checklist()})

        if path == "/api/piq":
            return self._send_json({"piq": get_piq()})

        if path == "/api/config":
            cfg = load_config()
            key = cfg.get("gemini_api_key", "")
            masked = ("***" + key[-4:]) if len(key) > 6 else ("***SET***" if key else "")
            safe = dict(cfg)
            safe["gemini_api_key"] = masked
            safe["has_gemini_key"] = bool(key)
            return self._send_json({"config": safe})

        self.send_error(HTTPStatus.NOT_FOUND, "Unknown route")

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except Exception as exc:
            return self._send_json({"error": f"Invalid JSON: {exc}"}, 400)

        if path == "/api/ocr":
            UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
            files = body.get("files", [])
            saved_paths = []
            saved_urls = []
            for f in files:
                orig = Path(f.get("name", "sheet.jpg")).name
                ext = Path(orig).suffix.lower() or ".jpg"
                if ext not in {".jpg", ".jpeg", ".png", ".webp", ".pdf", ".heic"}:
                    ext = ".jpg"
                safe_name = f"{uuid.uuid4().hex[:10]}_{re.sub(r'[^a-zA-Z0-9._-]', '_', Path(orig).stem)}{ext}"
                b64 = f.get("data_base64", "")
                if "," in b64:
                    b64 = b64.split(",", 1)[1]
                dest = UPLOAD_DIR / safe_name
                dest.write_bytes(base64.b64decode(b64))
                saved_paths.append(str(dest))
                saved_urls.append(f"/uploads/{safe_name}")

            ocr_res = run_ocr(saved_paths)
            return self._send_json({
                "uploaded_files": saved_paths,
                "uploaded_urls": saved_urls,
                "ocr_text": ocr_res.get("combinedText", ""),
                "ocr_confidence": ocr_res.get("averageConfidence", 0.0),
                "error": ocr_res.get("error"),
            })

        if path == "/api/submit":
            test_type = body.get("test_type", "TAT").upper()
            prompt_payload = body.get("prompt_payload", {})
            submitted_text = body.get("submitted_text", "").strip()
            ocr_text = body.get("ocr_text", "").strip()
            effective_text = submitted_text or ocr_text
            uploaded_files = body.get("uploaded_files", [])
            planned_sec = int(body.get("duration_planned_sec", 0))
            actual_sec = int(body.get("duration_actual_sec", 0))
            answers_map = body.get("answers_map")

            eval_res = evaluate_submission(
                test_type=test_type,
                prompt_payload=prompt_payload,
                submitted_text=effective_text,
                uploaded_files=uploaded_files,
                planned_sec=planned_sec,
                actual_sec=actual_sec,
                answers_map=answers_map,
            )

            aid = save_attempt({
                "test_type": test_type,
                "deck_id": body.get("deck_id", ""),
                "deck_name": body.get("deck_name", ""),
                "mode": body.get("mode", "paper"),
                "duration_planned_sec": planned_sec,
                "duration_actual_sec": actual_sec,
                "total_items": int(body.get("total_items", 1)),
                "attempted_items": int(eval_res.get("attempted_items", 0)),
                "prompt_payload": prompt_payload,
                "submitted_text": effective_text,
                "ocr_text": ocr_text,
                "ocr_confidence": float(body.get("ocr_confidence", 0.0)),
                "uploaded_files": uploaded_files,
                "evaluator_engine": eval_res.get("evaluator_engine", "local-ssb-rubric"),
                "overall_score": float(eval_res.get("overall_score", 0.0)),
                "verdict": eval_res.get("verdict", ""),
                "olq_scores": eval_res.get("olq_scores", {}),
                "evaluation_json": eval_res,
            })

            return self._send_json({
                "attempt_id": aid,
                "attempt": get_attempt(aid),
                "summary": get_progress_summary(),
            })

        if path.startswith("/api/re_evaluate/"):
            try:
                aid = int(path.split("/")[-1])
            except ValueError:
                return self._send_json({"error": "Invalid ID"}, 400)
            att = get_attempt(aid)
            if not att:
                return self._send_json({"error": "Not found"}, 404)
            eval_res = evaluate_submission(
                test_type=att["test_type"],
                prompt_payload=att["prompt_payload"],
                submitted_text=att["submitted_text"],
                uploaded_files=att["uploaded_files"],
                planned_sec=att["duration_planned_sec"],
                actual_sec=att["duration_actual_sec"],
            )
            update_attempt_evaluation(
                aid,
                eval_res.get("evaluator_engine", "local-ssb-rubric"),
                float(eval_res.get("overall_score", 0.0)),
                eval_res.get("verdict", ""),
                eval_res.get("olq_scores", {}),
                eval_res,
            )
            return self._send_json({"attempt": get_attempt(aid), "summary": get_progress_summary()})

        if path == "/api/checklist":
            item_id = body.get("item_id", "")
            checked = bool(body.get("checked", False))
            notes = body.get("notes", "")
            if not item_id:
                return self._send_json({"error": "item_id required"}, 400)
            set_checklist_item(item_id, checked, notes)
            return self._send_json({"state": get_checklist()})

        if path == "/api/piq":
            saved = save_piq(body.get("piq", body))
            return self._send_json({"piq": saved})

        if path == "/api/config":
            cfg = save_config(body.get("config", body))
            key = cfg.get("gemini_api_key", "")
            safe = dict(cfg)
            safe["gemini_api_key"] = ("***" + key[-4:]) if len(key) > 6 else ("***SET***" if key else "")
            safe["has_gemini_key"] = bool(key)
            return self._send_json({"config": safe})

        self.send_error(HTTPStatus.NOT_FOUND, "Unknown POST route")


def main():
    init_db()
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    server = ThreadingHTTPServer(("127.0.0.1", port), SSBHandler)
    print(f"SSB Command Prep running at http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()


if __name__ == "__main__":
    main()
