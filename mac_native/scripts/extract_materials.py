#!/usr/bin/env python3
"""Extract all SSB preparation materials from /Users/sachinkanyal/Documents/Ssbmaterial."""

import hashlib
import json
import os
import re
import struct
import subprocess
import zlib
from pathlib import Path

SOURCE_DIR = Path("/Users/sachinkanyal/Documents/Ssbmaterial")
BASE_DIR = Path("/Users/sachinkanyal/.gemini/antigravity/scratch/ssb-command-prep")
MAT_DIR = BASE_DIR / "data" / "materials"
TAT_DIR = MAT_DIR / "tat"
PPDT_DIR = MAT_DIR / "ppdt"


def write_png(path: Path, width: int, height: int, rgb_bytes: bytes):
    """Write an 8-bit RGB PNG using Python stdlib only."""
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    stride = width * 3
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter type 0
        raw.extend(rgb_bytes[y * stride:(y + 1) * stride])
    idat = zlib.compress(bytes(raw), 6)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    path.write_bytes(png)


def extract_tat_images():
    TAT_DIR.mkdir(parents=True, exist_ok=True)
    pdf_path = SOURCE_DIR / "100 TAT Images.pdf"
    data = pdf_path.read_bytes()

    smasks = set(int(x) for x in re.findall(rb"/SMask\s+(\d+)\s+0\s+R", data))
    # Map object id -> parsed image info
    objects = {}
    pattern = re.compile(rb"(\d+)\s+0\s+obj\s*<<([^>]*?/Subtype\s*/Image[^>]*?)>>\s*stream\r?\n", re.S)
    for m in pattern.finditer(data):
        oid = int(m.group(1))
        if oid in smasks:
            continue
        hdr = m.group(2)
        if b"/ImageMask true" in hdr:
            continue
        w_m = re.search(rb"/Width\s+(\d+)", hdr)
        h_m = re.search(rb"/Height\s+(\d+)", hdr)
        flt_m = re.search(rb"/Filter\s*/(\w+)", hdr)
        if not (w_m and h_m and flt_m):
            continue
        w, h = int(w_m.group(1)), int(h_m.group(1))
        flt = flt_m.group(1).decode()
        if w < 100 or h < 100:
            continue
        start = m.end()
        end = data.find(b"endstream", start)
        if end == -1:
            continue
        stream = data[start:end].rstrip(b"\r\n")
        objects[oid] = (w, h, flt, hdr, stream)

    # Sort by PDF page appearance if possible, else by oid
    page_order = []
    seen_oids = set()
    # Find page objects and their XObject references
    for pm in re.finditer(rb"<<[^>]*?/Type\s*/Page\b[^>]*?>>", data, re.S):
        pdict = pm.group(0)
        # Find XObject dict refs or inline XObjects
        for xo in re.findall(rb"/Im\d+\s+(\d+)\s+0\s+R", pdict):
            oid = int(xo)
            if oid in objects and oid not in seen_oids:
                seen_oids.add(oid)
                page_order.append(oid)
    # Also scan XObject Resource dicts in document order
    for xm in re.finditer(rb"/XObject\s*<<([^>]+)>>", data, re.S):
        for xo in re.findall(rb"\s(\d+)\s+0\s+R", xm.group(1)):
            oid = int(xo)
            if oid in objects and oid not in seen_oids:
                seen_oids.add(oid)
                page_order.append(oid)
    for oid in sorted(objects.keys()):
        if oid not in seen_oids:
            seen_oids.add(oid)
            page_order.append(oid)

    manifest = []
    seen_hashes = set()
    idx = 0
    for oid in page_order:
        w, h, flt, hdr, stream = objects[oid]
        digest = hashlib.md5(stream).hexdigest()
        if digest in seen_hashes:
            continue
        seen_hashes.add(digest)
        idx += 1
        if flt == "DCTDecode":
            # Trim trailing garbage before JPEG EOI if needed
            if not stream.startswith(b"\xff\xd8"):
                continue
            fname = f"tat_{idx:03d}.jpg"
            (TAT_DIR / fname).write_bytes(stream)
            manifest.append({"id": idx, "filename": fname, "width": w, "height": h, "source_oid": oid})
        elif flt == "FlateDecode":
            try:
                raw = zlib.decompress(stream)
            except Exception:
                continue
            is_mask = b"/ImageMask true" in hdr or b"/BitsPerComponent 1" in hdr
            fname = f"tat_{idx:03d}.png"
            if is_mask:
                row_bytes = (w + 7) // 8
                rgb = bytearray(w * h * 3)
                for y in range(h):
                    row_off = y * row_bytes
                    for x in range(w):
                        b = raw[row_off + (x >> 3)] if row_off + (x >> 3) < len(raw) else 0
                        bit = (b >> (7 - (x & 7))) & 1
                        val = 255 if bit else 20  # ImageMask 1 = transparent/bg or ink
                        # Check Decode [1 0] vs default [0 1]
                        if b"/Decode [1 0]" in hdr or b"/Decode[1 0]" in hdr:
                            val = 20 if bit else 255
                        p = (y * w + x) * 3
                        rgb[p] = rgb[p + 1] = rgb[p + 2] = val
                write_png(TAT_DIR / fname, w, h, bytes(rgb))
                manifest.append({"id": idx, "filename": fname, "width": w, "height": h, "source_oid": oid})
            elif len(raw) >= w * h * 3:
                write_png(TAT_DIR / fname, w, h, raw[:w * h * 3])
                manifest.append({"id": idx, "filename": fname, "width": w, "height": h, "source_oid": oid})

    (MAT_DIR / "tat_manifest.json").write_text(json.dumps(manifest, indent=2))
    print(f"Extracted {len(manifest)} TAT images")


def extract_ppdt_pages_and_crop():
    PPDT_DIR.mkdir(parents=True, exist_ok=True)
    pdf_path = SOURCE_DIR / "Screening test.pdf"
    data = pdf_path.read_bytes()
    pages = []
    for i, m in enumerate(re.finditer(rb"<<([^>]*?/Subtype\s*/Image[^>]*?/Filter\s*/DCTDecode[^>]*?)>>\s*stream\r?\n", data, re.S)):
        start = m.end()
        end = data.find(b"endstream", start)
        jpg = data[start:end].rstrip(b"\r\n")
        p = PPDT_DIR / f"screening_page_{i+1}.jpg"
        p.write_bytes(jpg)
        pages.append(p)

    # Crop the 6 individual PPDT practice pictures from page 2 (scr_2) and page 3 (scr_3) via Swift CoreGraphics
    swift_crop = r'''
import Foundation
import ImageIO
import CoreGraphics

func crop(_ srcPath: String, _ dstPath: String, rx: Double, ry: Double, rw: Double, rh: Double) {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: srcPath) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return }
    let W = Double(img.width), H = Double(img.height)
    let rect = CGRect(x: rx * W, y: ry * H, width: rw * W, height: rh * H)
    guard let cropped = img.cropping(to: rect) else { return }
    guard let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: dstPath) as CFURL, "public.jpeg" as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(dest, cropped, nil)
    CGImageDestinationFinalize(dest)
}

let dir = CommandLine.arguments[1]
// Page 2 (screening_page_2.jpg) has 3 pictures on right column
crop("\(dir)/screening_page_2.jpg", "\(dir)/ppdt_01.jpg", rx: 0.50, ry: 0.21, rw: 0.43, rh: 0.24)
crop("\(dir)/screening_page_2.jpg", "\(dir)/ppdt_02.jpg", rx: 0.50, ry: 0.46, rw: 0.43, rh: 0.24)
crop("\(dir)/screening_page_2.jpg", "\(dir)/ppdt_03.jpg", rx: 0.50, ry: 0.71, rw: 0.43, rh: 0.24)
// Page 3 (screening_page_3.jpg) has 3 pictures on left column
crop("\(dir)/screening_page_3.jpg", "\(dir)/ppdt_04.jpg", rx: 0.08, ry: 0.07, rw: 0.41, rh: 0.25)
crop("\(dir)/screening_page_3.jpg", "\(dir)/ppdt_05.jpg", rx: 0.07, ry: 0.34, rw: 0.41, rh: 0.24)
crop("\(dir)/screening_page_3.jpg", "\(dir)/ppdt_06.jpg", rx: 0.06, ry: 0.60, rw: 0.41, rh: 0.26)
'''
    subprocess.run(["swift", "-", str(PPDT_DIR)], input=swift_crop, text=True, check=True)
    ppdt_manifest = [
        {"id": 1, "filename": "ppdt_01.jpg", "title": "Office / Discussion Scene (2 Characters)", "source": "Screening test.pdf p.2"},
        {"id": 2, "filename": "ppdt_02.jpg", "title": "Rural / Outdoor Tree & Figures (3 Characters)", "source": "Screening test.pdf p.2"},
        {"id": 3, "filename": "ppdt_03.jpg", "title": "Large Crowd / Gathering Scene", "source": "Screening test.pdf p.2"},
        {"id": 4, "filename": "ppdt_04.jpg", "title": "Four Figures Outdoor / Rural Action", "source": "Screening test.pdf p.3"},
        {"id": 5, "filename": "ppdt_05.jpg", "title": "Desk / Counselling / Office Conversation", "source": "Screening test.pdf p.3"},
        {"id": 6, "filename": "ppdt_06.jpg", "title": "Elephant & Riders Forest Scene", "source": "Screening test.pdf p.3"},
    ]
    (MAT_DIR / "ppdt_manifest.json").write_text(json.dumps(ppdt_manifest, indent=2))
    print(f"Extracted {len(ppdt_manifest)} PPDT practice pictures")


def read_ole_stream(path: Path, stream_name="PowerPoint Document"):
    data = path.read_bytes()
    if data[:8] != b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return None
    sector_shift = struct.unpack_from("<H", data, 30)[0]
    sector_size = 1 << sector_shift
    first_dir_sector = struct.unpack_from("<I", data, 48)[0]
    difat = list(struct.unpack_from("<109I", data, 76))
    fat_sectors = [s for s in difat if s < 0xFFFFFFFC]

    def read_sec(s):
        off = (s + 1) * sector_size
        return data[off:off + sector_size]

    fat = []
    for fs in fat_sectors:
        sec = read_sec(fs)
        fat.extend(struct.unpack(f"<{sector_size // 4}I", sec))

    def read_chain(start):
        out = bytearray()
        s = start
        seen = set()
        while s < 0xFFFFFFFC and s not in seen:
            seen.add(s)
            out.extend(read_sec(s))
            s = fat[s]
        return bytes(out)

    dir_bytes = read_chain(first_dir_sector)
    for i in range(0, len(dir_bytes), 128):
        e = dir_bytes[i:i + 128]
        if len(e) < 128:
            break
        nlen = struct.unpack_from("<H", e, 64)[0]
        if nlen < 2:
            continue
        name = e[:nlen - 2].decode("utf-16le", errors="ignore")
        start_sec = struct.unpack_from("<I", e, 116)[0]
        size = struct.unpack_from("<I", e, 120)[0]
        if name == stream_name:
            return read_chain(start_sec)[:size]
    return None


def scan_ppt_text_atoms(raw: bytes):
    texts = []
    i = 0
    while i + 8 <= len(raw):
        ver_inst, rtype, rlen = struct.unpack_from("<HHI", raw, i)
        if rtype in (0x0FA0, 0x0FA8) and (ver_inst & 0x0F) == 0 and 1 <= rlen <= 50000 and i + 8 + rlen <= len(raw):
            payload = raw[i + 8:i + 8 + rlen]
            if rtype == 0x0FA0:
                if rlen % 2 == 0:
                    t = payload.decode("utf-16le", errors="ignore").strip()
                    if t:
                        texts.append(t.replace("\r", "\n"))
            else:
                t = payload.decode("latin1", errors="ignore").strip()
                if t:
                    texts.append(t.replace("\r", "\n"))
            i += 8 + rlen
        else:
            i += 1
    return texts


NOISE_EXACT = {
    "*", ".", "**", "-", "_", "past", "present", "future", "default design",
    "slide", "wat", "srt", "ssb", "end", "thank you", "all the best",
}


def clean_wat_word(t: str):
    t = re.sub(r"\s+", " ", t).strip()
    if not t:
        return None
    low = t.lower()
    if low in NOISE_EXACT:
        return None
    if low.endswith(".wav") or "click to edit" in low or "___ppt" in low or "slide" in low:
        return None
    if re.fullmatch(r"\d+\.?", t):
        return None
    # Remove leading numbering like "1. " or "12)"
    t = re.sub(r"^\d+[\.\)\-\s]+", "", t).strip()
    if not t or len(t) > 45 or not any(c.isalpha() for c in t):
        return None
    return t.upper()


def extract_wat_decks():
    decks = []
    master_words = []
    seen_master = set()

    wat_files = sorted([p for p in SOURCE_DIR.glob("WAT*.ppt") if not p.name.startswith("~$")])
    for p in wat_files:
        raw = read_ole_stream(p)
        if not raw:
            continue
        atoms = scan_ppt_text_atoms(raw)
        words = []
        seen_deck = set()
        for a in atoms:
            for line in a.split("\n"):
                w = clean_wat_word(line)
                if w and w not in seen_deck:
                    seen_deck.add(w)
                    words.append(w)
                    if w not in seen_master:
                        seen_master.add(w)
                        master_words.append(w)
        if words:
            decks.append({
                "id": re.sub(r"[^a-z0-9]+", "_", p.stem.lower()).strip("_"),
                "name": p.stem,
                "source_file": p.name,
                "count": len(words),
                "words": words,
            })

    # Also parse Word-Association-Test-WAT-Part-5-eBook-SSBCrack.pdf for model sentences + qualities
    wat_pdf_samples = extract_wat_pdf_samples()
    payload = {
        "decks": decks,
        "master_words": master_words,
        "ebook_samples": wat_pdf_samples,
    }
    (MAT_DIR / "wat_decks.json").write_text(json.dumps(payload, indent=2))
    print(f"Extracted {len(decks)} WAT decks ({len(master_words)} unique words) + {len(wat_pdf_samples)} eBook sample words")


def extract_wat_pdf_samples():
    pdf_path = SOURCE_DIR / "Word-Association-Test-WAT-Part-5-eBook-SSBCrack.pdf"
    swift_dump = r'''
import PDFKit
import Foundation
if let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1])) {
    for i in 0..<doc.pageCount {
        print("===PAGE \(i+1)===")
        print(doc.page(at: i)?.string ?? "")
    }
}
'''
    res = subprocess.run(["swift", "-", str(pdf_path)], input=swift_dump, capture_output=True, text=True, check=True)
    text = res.stdout
    samples = []
    # Match numbered entries like "1. Indefinite\nSentence Qualities Shown\n..."
    blocks = re.split(r"\n(?=\d{1,3}\.\s+[A-Za-z][A-Za-z\- ]{1,30}\n)", text)
    for b in blocks:
        m = re.match(r"^(\d{1,3})\.\s+([A-Za-z][A-Za-z\- ]{1,30})\n(.*)$", b.strip(), re.S)
        if not m:
            continue
        word = m.group(2).strip().upper()
        body = m.group(3)
        body = re.sub(r"WORD ASSOCIATION TEST EBOOK.*?SSBCRACK\.COM", "", body)
        body = re.sub(r"===PAGE \d+===", "", body)
        body = body.replace("Sentence Qualities Shown", "").strip()
        lines = [ln.strip() for ln in body.splitlines() if ln.strip()]
        if lines:
            samples.append({"word": word, "examples_raw": " ".join(lines)[:700]})
    return samples


def extract_srt_decks():
    decks = []
    srt_files = sorted([p for p in SOURCE_DIR.glob("SRT-*.ppt") if not p.name.startswith("~$")])
    for p in srt_files:
        raw = read_ole_stream(p)
        if not raw:
            continue
        atoms = scan_ppt_text_atoms(raw)
        situations = []
        seen_norm = set()
        for a in atoms:
            t = re.sub(r"\s+", " ", a).strip()
            low = t.lower()
            if len(t) < 20:
                continue
            if "click to edit" in low or low.endswith(".wav") or "___ppt" in low:
                continue
            # Strip leading number if present
            cleaned = re.sub(r"^\d+[\.\)\-\s]+", "", t).strip()
            norm = re.sub(r"[^a-z0-9]", "", cleaned.lower())[:80]
            if norm and norm not in seen_norm:
                seen_norm.add(norm)
                situations.append({"num": len(situations) + 1, "text": cleaned})
        if situations:
            decks.append({
                "id": re.sub(r"[^a-z0-9]+", "_", p.stem.lower()).strip("_"),
                "name": p.stem,
                "source_file": p.name,
                "count": len(situations),
                "situations": situations,
            })
    (MAT_DIR / "srt_decks.json").write_text(json.dumps(decks, indent=2))
    total = sum(d["count"] for d in decks)
    print(f"Extracted {len(decks)} SRT decks ({total} unique situations)")


def extract_oir_sets():
    pdf_path = SOURCE_DIR / "OIR-TEST-EBOOK-SSBCRACK-PART-3.pdf"
    swift_dump = r'''
import PDFKit
import Foundation
if let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1])) {
    for i in 3..<doc.pageCount {
        print("\n===PAGE \(i+1)===\n")
        print(doc.page(at: i)?.string ?? "")
    }
}
'''
    res = subprocess.run(["swift", "-", str(pdf_path)], input=swift_dump, capture_output=True, text=True, check=True)
    full_text = res.stdout
    # Clean PDF page headers
    full_text = re.sub(r"OIR TEST\s*\|\s*shop\.ssbcrack\.com", "", full_text)
    full_text = re.sub(r"===PAGE \d+===", "", full_text)

    # Split by "Test Name"
    sections = re.split(r"(?=Test Name\s+)", full_text)
    oir_sets = []
    for sec in sections:
        sec = sec.strip()
        if not sec.startswith("Test Name"):
            continue
        header_m = re.match(r"Test Name\s+(.+?)\s+Total Questions\s+(\d+)(.*)", sec, re.S)
        if not header_m:
            continue
        test_name = re.sub(r"\s+", " ", header_m.group(1)).replace("\xad", "-").strip()
        body = header_m.group(3).strip()

        # Parse numbered questions: 1. ... a. ... b. ... c. ... d. ... Answer. ...
        q_blocks = re.split(r"\n(?=\d{1,2}\.\s)", "\n" + body)
        questions = []
        for qb in q_blocks:
            qb = qb.strip()
            qm = re.match(r"^(\d{1,2})\.\s+(.*?)$", qb, re.S)
            if not qm:
                continue
            q_num = int(qm.group(1))
            q_rest = qm.group(2).strip()

            # Extract Answer
            ans_m = re.search(r"\bAnswer\.\s*([^\n]+)", q_rest)
            ans = ans_m.group(1).strip() if ans_m else ""
            # Extract Solution
            sol_m = re.search(r"\bSolution\.\s*(.*?)(?=\bAnswer\.|$)", q_rest, re.S)
            sol = re.sub(r"\s+", " ", sol_m.group(1)).strip() if sol_m else ""

            # Extract options a. b. c. d. before Solution/Answer
            pre_sol = re.split(r"\b(?:Solution|Answer)\.", q_rest, maxsplit=1)[0].strip()
            opt_splits = re.split(r"\n(?=[a-d]\.\s)", pre_sol)
            prompt = re.sub(r"\s+", " ", opt_splits[0]).strip()
            options = {}
            for os_part in opt_splits[1:]:
                om = re.match(r"^([a-d])\.\s+(.*)$", os_part.strip(), re.S)
                if om:
                    options[om.group(1)] = re.sub(r"\s+", " ", om.group(2)).strip()

            if prompt and ans:
                questions.append({
                    "num": q_num,
                    "prompt": prompt,
                    "options": options,
                    "answer": ans,
                    "solution": sol,
                })

        if questions:
            oir_sets.append({
                "id": re.sub(r"[^a-z0-9]+", "_", test_name.lower()).strip("_"),
                "name": test_name,
                "count": len(questions),
                "recommended_minutes": max(8, round(len(questions) * 0.5)),
                "questions": questions,
            })

    (MAT_DIR / "oir_sets.json").write_text(json.dumps(oir_sets, indent=2))
    total_q = sum(s["count"] for s in oir_sets)
    print(f"Extracted {len(oir_sets)} OIR test sets ({total_q} questions)")


def extract_lesson_plan():
    doc_path = SOURCE_DIR / "LESSON PLAN - SSB INTERVIEW.doc"
    res = subprocess.run(["textutil", "-convert", "txt", "-stdout", str(doc_path)], capture_output=True, text=True, check=True)
    raw = res.stdout
    lines = [ln.rstrip() for ln in raw.splitlines()]

    # Split into major lessons
    lessons = []
    markers = [
        ("olq", "Essential Qualities of a Serving Officer (OLQs)", 0),
        ("wat", "Word Association Test (WAT) Coaching Plan", None),
        ("tat", "Thematic Apperception Test (TAT) & Psychologist Comments", None),
        ("srt", "Situation Reaction Test (SRT) Coaching Plan", None),
    ]
    indices = [0]
    for i, ln in enumerate(lines):
        if "TEST OF PERSONALITY-WORD ASSOCIATION TEST" in ln:
            indices.append(i)
        elif "TEST OF PERSONALITY-THEMATIC APPRECIATION TEST" in ln:
            indices.append(i)
        elif "TEST OF PERSONALITY-SITUATION REACTION TEST" in ln:
            indices.append(i)
    indices.append(len(lines))

    for idx, (lid, title, _) in enumerate(markers):
        if idx + 1 < len(indices):
            chunk = "\n".join(lines[indices[idx]:indices[idx + 1]]).strip()
            # Clean excessive blank lines
            chunk = re.sub(r"\n{3,}", "\n\n", chunk)
            lessons.append({"id": lid, "title": title, "content": chunk})

    (MAT_DIR / "lesson_plan.json").write_text(json.dumps(lessons, indent=2))
    print(f"Extracted {len(lessons)} Lesson Plan modules")


def build_doctrine_and_callup():
    doctrine = {
        "olqs": [
            {"factor": "Factor I: Planning & Organising", "code": "EI", "name": "Effective Intelligence", "desc": "Practical intelligence applied to solve everyday & novel situations efficiently."},
            {"factor": "Factor I: Planning & Organising", "code": "RA", "name": "Reasoning Ability", "desc": "Grasping essentials, logical analysis, and arriving at sound conclusions."},
            {"factor": "Factor I: Planning & Organising", "code": "OA", "name": "Organising Ability", "desc": "Arranging resources, manpower, time, and sequence systematically for a goal."},
            {"factor": "Factor I: Planning & Organising", "code": "PE", "name": "Power of Expression", "desc": "Clear, concise, and persuasive communication in writing and speech."},
            {"factor": "Factor II: Social Adjustment", "code": "SA", "name": "Social Adaptability", "desc": "Adjusting smoothly with people of varied backgrounds, superiors, peers, and subordinates."},
            {"factor": "Factor II: Social Adjustment", "code": "CO", "name": "Cooperation", "desc": "Willingness to work harmoniously in a team toward a collective objective."},
            {"factor": "Factor II: Social Adjustment", "code": "SR", "name": "Sense of Responsibility", "desc": "Owning duties, adhering to moral/social standards, and executing tasks without supervision."},
            {"factor": "Factor III: Social Effectiveness", "code": "IN", "name": "Initiative", "desc": "Taking the first positive step in an unfamiliar or unstructured situation."},
            {"factor": "Factor III: Social Effectiveness", "code": "SC", "name": "Self-Confidence", "desc": "Faith in one's ability to handle challenges calmly without arrogance."},
            {"factor": "Factor III: Social Effectiveness", "code": "SD", "name": "Speed of Decision", "desc": "Reaching workable, timely decisions under pressure."},
            {"factor": "Factor III: Social Effectiveness", "code": "IG", "name": "Ability to Influence the Group", "desc": "Inspiring willing cooperation and guiding peers through logic and example."},
            {"factor": "Factor III: Social Effectiveness", "code": "LI", "name": "Liveliness", "desc": "Buoyant, cheerful attitude that keeps morale high during stress or setbacks."},
            {"factor": "Factor IV: Dynamic", "code": "DE", "name": "Determination", "desc": "Sustained effort and resolve to achieve goals despite obstacles."},
            {"factor": "Factor IV: Dynamic", "code": "CU", "name": "Courage", "desc": "Calculated willingness to face physical or moral risk and stand by principles."},
            {"factor": "Factor IV: Dynamic", "code": "ST", "name": "Stamina", "desc": "Physical and mental endurance to perform steadily over prolonged stress."},
        ],
        "schedule_5_days": [
            {
                "day": "Day 0 (Arrival)",
                "title": "Reporting & Documentation",
                "events": [
                    "Report at Selection Centre North, Near PAP Chowk, Jalandhar by 06:00 AM (No entry after 06:30 AM; pickup bus at Jalandhar Cantt Platform 1 at 05:00 AM departing 05:50 AM).",
                    "Document verification (Originals + 2 self-attested copies, 3 PIQ copies, Appendices A-N).",
                    "Chest Number allocation, mobile phone deposit, administrative briefing."
                ]
            },
            {
                "day": "Day 1 (Stage I)",
                "title": "Screening Test (OIR + PPDT)",
                "events": [
                    "OIR Test: Two booklets (Verbal & Non-Verbal Reasoning), 40-50 Qs each (~17-30 min per booklet). Aim for OIR 1 or 2.",
                    "PPDT: Hazy picture shown for 30 sec -> 1 min to mark Box (No. of characters, Age, Sex, Mood) & Action + 4 min Story Writing -> Tea break -> 1 min Individual Narration (without reading paper) -> 15 min Group Discussion for Common Story.",
                    "Stage I results declared afternoon; screened-in candidates get new chest numbers."
                ]
            },
            {
                "day": "Day 2 (Stage II - Psych)",
                "title": "Psychological Battery",
                "events": [
                    "TAT (Thematic Apperception Test): 11 hazy/clear pictures + 1 Blank slide. 30 sec viewing + 4 min writing per slide (48 min total). Assesses Hero, Past-Present-Future structure, constructive action.",
                    "WAT (Word Association Test): 60 words shown for 15 sec each (15 min total). First spontaneous constructive sentence.",
                    "SRT (Situation Reaction Test): 60 real-life situations in a booklet, 30 min total (~30 sec/situation). Practical, complete, courageous action.",
                    "SDT (Self-Description Test): 15 min total covering 5 viewpoints (Parents, Teachers/Superiors, Friends, Self, Ideal/Improvement).",
                    "Personal Interviews (PI) begin in afternoon for selected chest numbers."
                ]
            },
            {
                "day": "Day 3 (Stage II - GTO 1)",
                "title": "Group Testing Officer — Day 1",
                "events": [
                    "Group Discussion (GD): 2 topics (15-20 min each), unstructured peer discussion.",
                    "Group Planning Exercise (GPE / MPE): Map model briefing -> 5 min read -> 10 min written individual plan -> 15 min GD -> Common plan narration.",
                    "PGT (Progressive Group Task): 4 stages with planks, balli, rope, load; Color/Group/Rigidity/Distance rules.",
                    "HGT (Half Group Task): Smaller group of 4-5 for closer individual assessment.",
                    "GOR (Snake Race): Team obstacle race carrying coiled tent/snake.",
                    "Personal Interviews continue in afternoon."
                ]
            },
            {
                "day": "Day 4 (Stage II - GTO 2)",
                "title": "Group Testing Officer — Day 2",
                "events": [
                    "Lecturette: Pick card with 4 topics, 3 min prep + 3 min extempore speech.",
                    "Individual Obstacles (IO): 10 numbered obstacles (1-10 pts) in 3 minutes.",
                    "Command Task (CT): Act as Commander, pick 2 subordinates, solve obstacle task under GTO pressure.",
                    "Final Group Task (FGT): Full group final obstacle task.",
                    "Remaining Personal Interviews completed."
                ]
            },
            {
                "day": "Day 5 (Conference)",
                "title": "Board Conference & Results",
                "events": [
                    "Brief appearance before full board (President, Dy President, Psychologists, GTOs, IO).",
                    "Cross-verification of borderline cases across Manasa (Psych), Vacha (IO), Karmana (GTO).",
                    "Final Recommendation Result declared; recommended candidates proceed for 4-5 days of Medicals."
                ]
            }
        ],
        "ssc_tech_68_callup": {
            "entry": "SSC (Tech)-68 Course (Apr 2027)",
            "centre": "Selection Centre North, Near PAP Chowk, Jalandhar (~2 km from Jalandhar Cantt Rly Stn)",
            "reporting_time": "06:00 AM sharp (strictly closed after 06:30 AM). Bus at Platform 1 Parking Area at 05:00 AM (departs 05:50 AM).",
            "cutoffs": {
                "Civil": "60%",
                "Computer Science": "78%",
                "Electrical": "60%",
                "Electronics": "60%",
                "Mechanical": "60%",
                "Misc Engg Streams": "60%"
            },
            "checklist": [
                {"id": "arrival_form", "category": "Pre-Travel", "item": "Submit Arrival Confirmation Google Form at least 5 days before reporting date"},
                {"id": "piq_copies", "category": "Forms", "item": "Fill online PIQ on Join Indian Army Portal & carry 3 printed copies"},
                {"id": "online_app", "category": "Forms", "item": "1 copy of Online Application duly signed with self-attested photo"},
                {"id": "originals_10th", "category": "Originals + 2 Copies", "item": "Matriculation (10th) Certificate (only accepted DOB proof) & Marksheet"},
                {"id": "originals_12th", "category": "Originals + 2 Copies", "item": "10+2 Pass Certificate & Marksheet"},
                {"id": "originals_engg", "category": "Originals + 2 Copies", "item": "Engineering Degree / Provisional Degree (<6 months old) & ALL Semester Marksheets (stream name must match application)"},
                {"id": "cgpa_conv", "category": "Academic", "item": "CGPA-to-% Conversion Certificate (Appendix G for passed / Appendix H for final year, or university formula copy)"},
                {"id": "final_yr_app", "category": "Academic", "item": "If final year: Appendix F (Cumulative % undertaking) & Appendix J (Completion/No-Backlog cert by 01 Apr 2027)"},
                {"id": "id_proof", "category": "Identity", "item": "Original Valid ID (Aadhaar/Voter/Passport/DL/PAN) + 1 photocopy of Aadhaar + Delhi residence proof if applicable"},
                {"id": "app_a", "category": "Appendices", "item": "Appendix A: No Claim / Risk Certificate (signed; parent sign if <18)"},
                {"id": "app_b", "category": "Appendices", "item": "Appendix B: Eligibility Undertaking Certificate"},
                {"id": "app_c", "category": "Appendices", "item": "Appendix C: Certificate for Not Having Duplicate Profiles/IDs"},
                {"id": "app_e", "category": "Appendices", "item": "Appendix E: Details of Previous SSB Attempts"},
                {"id": "app_k", "category": "Appendices", "item": "Appendix K: Never Debarred / Not Withdrawn from PCTA Certificate"},
                {"id": "app_m", "category": "TA (First Attempt)", "item": "Appendix M (TA Form) + Tickets/Boarding Pass + Cancelled Cheque / 1st page Passbook copy"},
                {"id": "tattoo", "category": "Tattoo Policy", "item": "Only inner forearm / back of hand allowed; bring Exhibit I/II (Tribal) or Exhibit III (Non-Tribal) if applicable"},
                {"id": "photos", "category": "Kit & Gear", "item": "30 Passport size colour photos in light shirt, white background (head 25-35mm, not digitally edited)"},
                {"id": "dress_formals", "category": "Kit & Gear", "item": "1-2 sets Dark trouser + Light shirt, Black/Brown lace shoes, Neck tie (optional), NO institute logos"},
                {"id": "dress_gto", "category": "Kit & Gear", "item": "White shorts & T-shirts (Summer) / Track Suit (Dec-Feb Winter 5-20°C) + White Sports Shoes + 4 pairs socks (2W, 2B)"},
                {"id": "stationery", "category": "Kit & Gear", "item": "Blue/black pens, pencil, eraser, 10x A4 white sheets; Max ₹1000 extra cash; NO smartwatch/laptop/pendrive"}
            ]
        },
        "lecturette_topics": [
            {"category": "Defence & Security", "topics": ["Atmanirbhar Bharat in Defence", "Agnipath Scheme & Armed Forces", "Cyber Warfare & National Security", "Drone Warfare in Modern Conflicts", "India's Maritime Security in Indo-Pacific", "Border Infrastructure & BRO", "Role of Armed Forces in Disaster Relief", "Space Militarization & Defence Space Agency"]},
            {"category": "Technology & Engineering", "topics": ["Artificial Intelligence in Defence", "Semiconductor Mission India", "Electric Vehicles vs Green Hydrogen", "5G & Edge Computing in Battlefield", "Quantum Computing & Encryption", "Renewable Energy Transition", "Cybersecurity for Critical Infrastructure", "Robotics & Autonomous Systems"]},
            {"category": "National & Social", "topics": ["Uniform Civil Code", "Brain Drain vs Brain Gain", "Skill India & Youth Employability", "Women Empowerment in Armed Forces", "Urbanization & Smart Cities", "Mental Health Awareness in Youth", "Climate Change & Himalayan Ecology", "Sports Culture in India"]},
            {"category": "International Affairs", "topics": ["India-Middle East-Europe Economic Corridor", "BRICS Expansion & Global South", "QUAD & Indo-Pacific Stability", "India's Neighbourhood First Policy", "Global Supply Chain Resilience", "UN Reforms & India's UNSC Bid", "Arctic Geopolitics", "Energy Security & Crude Diplomacy"]}
        ],
        "gpe_scenarios": [
            {
                "id": "gpe_1",
                "title": "Dholpur River Flood & Sabotage Alert",
                "brief": "You are a group of 8 engineering students returning by jeep from a survey camp at Village Rampur (10 km north of Dholpur Town) at 3:00 PM. Your jeep gets a minor radiator leak near a T-junction. At the junction, you learn four urgent developments: (1) A villager rushes in saying a local timber bridge 3 km east across River Narmadi has partially collapsed with a school bus stuck dangerously on the edge (12 children inside). (2) A Forest Guard informs you that two armed poachers were seen planting explosives near the Railway Culvert 5 km south where the Shatabdi Express passes at 4:00 PM. (3) One of your teammates slipped on wet rocks and has a suspected ankle fracture with moderate bleeding. (4) A farmer asks for help because stray cattle entered his standing crop 2 km west. Resources: Your jeep (can be driven slowly with water refills for 15 km), 1 motorcycle belonging to the Forest Guard, a basic first-aid kit, 20m nylon rope, mobile network intermittent (works near Dholpur highway 4 km south), Police Station & PHC at Dholpur Town (10 km south). Sunset is at 6:00 PM.",
                "key_priorities": ["1. Immediate life-saving & catastrophic danger (Railway Culvert sabotage before 4:00 PM + School bus children rescue)", "2. Injured teammate stabilization & medical evacuation to PHC Dholpur", "3. Police/Railway Station alert as soon as network/town reached", "4. Low-priority crop/cattle issue delegated to villagers or addressed last", "5. Clear time-distance math, team splitting (e.g., 2 on bike, 4 in jeep, 2 with injured/first aid) and regrouping at Dholpur by 5:30 PM"]
            },
            {
                "id": "gpe_2",
                "title": "Hill Station Trek & Landslide Crisis",
                "brief": "You are 8 friends on a cycling expedition at Base Camp Pinewood (altitude 1800m). At 10:00 AM: (1) Heavy overnight rain caused a landslide 4 km uphill on NH-22 trapping a tourist tempo traveller; 2 passengers have head injuries. (2) An elderly caretaker at Forest Rest House (2 km east) suffered chest pain (suspected cardiac arrest) and needs urgent hospital transfer to District Hospital (14 km downhill). (3) A local boy reports high-tension electric wires snapped near the village water pump 1.5 km west, sparking dry grass near huts. (4) Your team's luggage van driver calls saying he ran out of diesel 6 km downhill and needs fuel. Resources: 6 geared cycles, 1 Forest Dept pickup truck at Rest House (driver available), 1 Walkie-Talkie at Forest Rest House linked to Range Office/Police, basic first-aid box, 1 fire extinguisher at Rest House. You must reach District HQ by 2:00 PM.",
                "key_priorities": ["1. Cardiac patient + landslide head-injury victims (critical golden hour)", "2. Snap electric wire fire hazard before it spreads to huts (alert electricity board via walkie-talkie + isolate area + extinguisher)", "3. Use pickup truck efficiently for cardiac patient + downhill relay to hospital, while cycles reach landslide & village pump", "4. Driver diesel issue solved via pickup/van return trip or local arrangement — lowest priority", "5. Explicit timings, manpower split, and regrouping plan"]
            }
        ]
    }
    (MAT_DIR / "ssb_doctrine.json").write_text(json.dumps(doctrine, indent=2))
    print("Built ssb_doctrine.json (15 OLQs, 5-day schedule, SSC Tech-68 callup, Lecturette & GPE scenarios)")


def main():
    MAT_DIR.mkdir(parents=True, exist_ok=True)
    extract_tat_images()
    extract_ppdt_pages_and_crop()
    extract_wat_decks()
    extract_srt_decks()
    extract_oir_sets()
    extract_lesson_plan()
    build_doctrine_and_callup()
    print("ALL MATERIALS EXTRACTED SUCCESSFULLY")


if __name__ == "__main__":
    main()
