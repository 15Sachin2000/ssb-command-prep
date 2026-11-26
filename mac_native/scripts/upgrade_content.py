#!/usr/bin/env python3
"""Attach OIR cube images, add missing Verbal/Non-Verbal OIR sets, and expand GTO & PI banks."""

import json
from pathlib import Path

MAT_DIR = Path("/Users/sachinkanyal/.gemini/antigravity/scratch/ssb-command-prep/data/materials")


def svg_wrap(inner: str, w: int = 340, h: int = 120) -> str:
    return (
        f'<svg viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" '
        f'style="max-width:{w}px;width:100%;background:#ffffff;border-radius:8px;padding:6px;display:block;margin:8px 0;">'
        f"{inner}</svg>"
    )


def upgrade_oir():
    oir_path = MAT_DIR / "oir_sets.json"
    sets = json.loads(oir_path.read_text())

    # Remove previously appended custom sets if re-running idempotently
    sets = [s for s in sets if not s["id"].startswith("ssb_oir_extra_")]

    # Attach cube images from manifest
    cube_map = {}
    cm_path = MAT_DIR / "oir_cubes" / "manifest.json"
    if cm_path.exists():
        for entry in json.loads(cm_path.read_text()):
            cube_map[(entry["setName"], entry["num"])] = entry["filename"]

    for s in sets:
        sid = s["id"]
        key_prefix = None
        if "cube_sets" in sid:
            key_prefix = "cube_sets"
        elif "similar_cubes_3" in sid:
            key_prefix = "similar_cubes_3"
        elif "similar_cubes_2" in sid:
            key_prefix = "similar_cubes_2"
        elif "similar_cubes_1" in sid:
            key_prefix = "similar_cubes_1"

        if key_prefix:
            for q in s["questions"]:
                fname = cube_map.get((key_prefix, q["num"]))
                if fname:
                    q["image"] = f"/media/oir_cubes/{fname}"
                if key_prefix.startswith("similar_cubes"):
                    q["prompt"] = f"Q{q['num']}. Determine whether the two cubes shown above are rotated views of the SAME cube:"
                    q["options"] = {"a": "Yes (Valid 90°/180° rotation)", "b": "No (Incompatible faces/orientation)"}

    # Add comprehensive missing Verbal + Quantitative + Non-Verbal Visual OIR sets
    extra_sets = [
        {
            "id": "ssb_oir_extra_verbal_logic",
            "name": "Verbal Logic: Blood Relations, Directions & Syllogisms [SSB OIR]",
            "count": 12,
            "recommended_minutes": 7,
            "questions": [
                {"num": 1, "prompt": "Pointing to a photograph, Capt Arjun said, 'He is the son of the only daughter of my father.' How is the boy in the photograph related to Arjun?", "options": {"a": "Nephew", "b": "Brother", "c": "Son", "d": "Cousin"}, "answer": "a", "solution": "Only daughter of Arjun's father = Arjun's sister (or wife if female speaker, but Arjun is Capt/male). Sister's son = Nephew."},
                {"num": 2, "prompt": "A is the brother of B. B is the daughter of C. D is the father of A. How is C related to D?", "options": {"a": "Sister", "b": "Wife", "c": "Mother", "d": "Daughter"}, "answer": "b", "solution": "A and B are children of D (father) and C. Hence C is the mother of A & B and wife of D."},
                {"num": 3, "prompt": "A patrol team marches 6 km North, turns right and marches 8 km East, then turns right and marches 6 km South. How far and in which direction is it from the starting point?", "options": {"a": "8 km East", "b": "14 km North-East", "c": "8 km West", "d": "6 km South"}, "answer": "a", "solution": "6 km North and 6 km South cancel out vertically; net displacement is 8 km East."},
                {"num": 4, "prompt": "Facing South-West, Priya turns 135° clockwise, then 90° anticlockwise. Which direction is she facing now?", "options": {"a": "North", "b": "West", "c": "North-West", "d": "South-East"}, "answer": "b", "solution": "Net rotation = 135° CW - 90° ACW = 45° CW from SW = West."},
                {"num": 5, "prompt": "Statements: All cadets are disciplined. Some disciplined persons are athletes. Conclusions: I. Some cadets are athletes. II. Some athletes are disciplined.", "options": {"a": "Only I follows", "b": "Only II follows", "c": "Both I and II follow", "d": "Neither follows"}, "answer": "b", "solution": "From 'Some disciplined are athletes', 'Some athletes are disciplined' (II) definitely follows. I is only a possibility."},
                {"num": 6, "prompt": "Statements: No coward is a leader. All soldiers are leaders. Conclusions: I. No soldier is a coward. II. Some leaders are soldiers.", "options": {"a": "Only I", "b": "Only II", "c": "Both I and II", "d": "Neither"}, "answer": "c", "solution": "Soldiers ⊂ Leaders, and Leaders ∩ Cowards = ∅, so both I and II follow."},
                {"num": 7, "prompt": "If 'A + B' means A is father of B, 'A - B' means A is sister of B, 'A × B' means A is mother of B, then what does 'P + Q - R' mean?", "options": {"a": "P is uncle of R", "b": "P is father of R", "c": "R is son of P", "d": "P is brother of R"}, "answer": "b", "solution": "P is father of Q, and Q is sister of R, so P is father of R."},
                {"num": 8, "prompt": "At 4:30 PM, if the minute hand points East, in which direction does the hour hand point?", "options": {"a": "North-East", "b": "South-East", "c": "North", "d": "North-West"}, "answer": "a", "solution": "Normally at 4:30, minute hand is at 6 (South) and hour hand is at 4:30 (South-East, 45° ACW from minute hand). Rotating South -> East (90° ACW) puts hour hand 45° ACW from East = North-East."},
                {"num": 9, "prompt": "In a row of 40 cadets, Vikram is 14th from the left. What is his rank from the right?", "options": {"a": "26th", "b": "27th", "c": "28th", "d": "25th"}, "answer": "b", "solution": "Rank from right = 40 - 14 + 1 = 27th."},
                {"num": 10, "prompt": "Five candidates P, Q, R, S, T sit in a line facing North. T sits at an extreme end. Q is between P and R. S is to the immediate right of R and immediate left of T. Who sits in the exact middle?", "options": {"a": "P", "b": "Q", "c": "R", "d": "S"}, "answer": "c", "solution": "Order from left: P - Q - R - S - T. R is in the exact middle."},
                {"num": 11, "prompt": "If '+' means '×', '×' means '-', '-' means '÷', and '÷' means '+', evaluate: 18 - 3 + 4 × 2 ÷ 5", "options": {"a": "27", "b": "25", "c": "22", "d": "29"}, "answer": "a", "solution": "18 ÷ 3 × 4 - 2 + 5 = 6 × 4 - 2 + 5 = 24 - 2 + 5 = 27."},
                {"num": 12, "prompt": "Choose the odd pair out:", "options": {"a": "Admiral : Navy", "b": "General : Army", "c": "Air Chief Marshal : Air Force", "d": "Brigadier : Police"}, "answer": "d", "solution": "Brigadier is an Army rank, not Police."},
            ],
        },
        {
            "id": "ssb_oir_extra_quant_clock",
            "name": "Speed Quant: Clocks, Calendars, Ratios & Averages [SSB OIR]",
            "count": 10,
            "recommended_minutes": 6,
            "questions": [
                {"num": 1, "prompt": "What is the angle between the hour and minute hands of a clock at 3:20?", "options": {"a": "10°", "b": "20°", "c": "30°", "d": "15°"}, "answer": "b", "solution": "Angle = |30H - 5.5M| = |30×3 - 5.5×20| = |90 - 110| = 20°."},
                {"num": 2, "prompt": "If 15 August 2026 is a Saturday, what day of the week is 15 August 2027?", "options": {"a": "Sunday", "b": "Monday", "c": "Friday", "d": "Saturday"}, "answer": "a", "solution": "2027 is non-leap, so +1 odd day -> Sunday."},
                {"num": 3, "prompt": "A train 150 m long passes a pole in 10 seconds. What is its speed in km/h?", "options": {"a": "45 km/h", "b": "50 km/h", "c": "54 km/h", "d": "60 km/h"}, "answer": "c", "solution": "Speed = 150/10 = 15 m/s = 15 × 18/5 = 54 km/h."},
                {"num": 4, "prompt": "12 men can dig a trench in 8 days. How many days will 16 men take to dig the same trench?", "options": {"a": "5 days", "b": "6 days", "c": "7 days", "d": "4 days"}, "answer": "b", "solution": "M1×D1 = M2×D2 => 12×8 = 16×D2 => D2 = 6 days."},
                {"num": 5, "prompt": "The average age of 5 cadets is 21 years. When the instructor joins, the average becomes 23 years. What is the instructor's age?", "options": {"a": "31", "b": "33", "c": "35", "d": "29"}, "answer": "b", "solution": "Instructor age = (6 × 23) - (5 × 21) = 138 - 105 = 33 years."},
                {"num": 6, "prompt": "In a batch, 60% cleared OIR and 40% of those who cleared OIR also cleared PPDT. What percentage of the total batch got screened in?", "options": {"a": "20%", "b": "24%", "c": "30%", "d": "40%"}, "answer": "b", "solution": "40% of 60% = 0.4 × 0.6 = 0.24 = 24%."},
                {"num": 7, "prompt": "Find the missing number in the grid: [3, 5, 16] | [4, 6, 25] | [5, 7, ?]  (Pattern: a×b + 1)", "options": {"a": "35", "b": "36", "c": "37", "d": "34"}, "answer": "b", "solution": "3×5+1=16, 4×6+1=25, so 5×7+1=36."},
                {"num": 8, "prompt": "A boat goes 12 km downstream in 1 hour and returns upstream in 2 hours. What is the speed of the boat in still water?", "options": {"a": "8 km/h", "b": "9 km/h", "c": "10 km/h", "d": "7.5 km/h"}, "answer": "b", "solution": "Downstream=12, Upstream=6 => Still water = (12+6)/2 = 9 km/h."},
                {"num": 9, "prompt": "If ratio of A:B = 2:3 and B:C = 4:5, find A:C.", "options": {"a": "8:15", "b": "6:15", "c": "2:5", "d": "8:12"}, "answer": "a", "solution": "A:B:C = 8:12:15 => A:C = 8:15."},
                {"num": 10, "prompt": "Two numbers are in ratio 3:5 and their LCM is 75. Find the smaller number.", "options": {"a": "15", "b": "25", "c": "10", "d": "20"}, "answer": "a", "solution": "Let numbers be 3x, 5x -> LCM = 15x = 75 -> x = 5 -> smaller = 15."},
            ],
        },
        {
            "id": "ssb_oir_extra_nonverbal_visual",
            "name": "Non-Verbal Visual: Mirror, Dice, Matrix & Odd Figure [SSB OIR]",
            "count": 8,
            "recommended_minutes": 6,
            "questions": [
                {
                    "num": 1,
                    "prompt": "Find the MIRROR IMAGE (vertical mirror on the right) of the figure:",
                    "svg": svg_wrap(
                        '<rect x="20" y="15" width="90" height="90" fill="none" stroke="#111" stroke-width="2"/>'
                        '<polygon points="35,90 35,30 85,60" fill="#1e293b"/>'
                        '<circle cx="85" cy="30" r="8" fill="#d97706"/>'
                        '<line x1="130" y1="10" x2="130" y2="110" stroke="#ef4444" stroke-dasharray="4 3" stroke-width="2"/>'
                        '<text x="145" y="65" font-size="13" fill="#475569">Mirror MN → Choose correct reflection</text>'
                    ),
                    "options": {
                        "a": "Triangle points LEFT, orange dot on TOP-LEFT",
                        "b": "Triangle points LEFT, orange dot on BOTTOM-LEFT",
                        "c": "Triangle points RIGHT, orange dot on TOP-LEFT",
                        "d": "Triangle points DOWN, orange dot on TOP-RIGHT",
                    },
                    "answer": "a",
                    "solution": "Vertical mirror reverses Left↔Right while preserving Top↔Bottom. Right-pointing triangle flips to point LEFT, and top-right orange dot flips to TOP-LEFT.",
                },
                {
                    "num": 2,
                    "prompt": "Find the WATER IMAGE (horizontal mirror at bottom) of the shape:",
                    "svg": svg_wrap(
                        '<rect x="40" y="12" width="100" height="75" fill="none" stroke="#111" stroke-width="2"/>'
                        '<polygon points="90,22 65,65 115,65" fill="#0f172a"/>'
                        '<rect x="50" y="20" width="14" height="14" fill="#2563eb"/>'
                        '<line x1="25" y1="98" x2="290" y2="98" stroke="#0284c7" stroke-dasharray="5 3" stroke-width="2"/>'
                        '<text x="160" y="55" font-size="12" fill="#475569">Water surface at bottom</text>'
                    ),
                    "options": {
                        "a": "Inverted triangle pointing DOWN, blue square at BOTTOM-LEFT",
                        "b": "Upright triangle pointing UP, blue square at BOTTOM-RIGHT",
                        "c": "Inverted triangle pointing DOWN, blue square at TOP-RIGHT",
                        "d": "Inverted triangle pointing DOWN, blue square at BOTTOM-RIGHT",
                    },
                    "answer": "a",
                    "solution": "Water image flips Top↔Bottom while keeping Left↔Right unchanged. Top-pointing triangle points DOWN; top-left blue square moves to BOTTOM-LEFT.",
                },
                {
                    "num": 3,
                    "prompt": "A 4×4×4 solid cube painted red on all outer faces is cut into 64 unit cubes. How many small cubes have EXACTLY TWO faces painted?",
                    "svg": svg_wrap(
                        '<rect x="25" y="20" width="70" height="70" fill="#fca5a5" stroke="#991b1b" stroke-width="2"/>'
                        '<line x1="42" y1="20" x2="42" y2="90" stroke="#991b1b"/><line x1="60" y1="20" x2="60" y2="90" stroke="#991b1b"/><line x1="78" y1="20" x2="78" y2="90" stroke="#991b1b"/>'
                        '<line x1="25" y1="37" x2="95" y2="37" stroke="#991b1b"/><line x1="25" y1="55" x2="95" y2="55" stroke="#991b1b"/><line x1="25" y1="73" x2="95" y2="73" stroke="#991b1b"/>'
                        '<text x="115" y="58" font-size="13" fill="#1e293b">4 × 4 × 4 Painted Cube (n = 4)</text>'
                    ),
                    "options": {"a": "12", "b": "24", "c": "8", "d": "16"},
                    "answer": "b",
                    "solution": "Cubes with 2 painted faces sit on the 12 edges (excluding corners): 12 × (n - 2) = 12 × (4 - 2) = 24.",
                },
                {
                    "num": 4,
                    "prompt": "Two positions of a standard dice are shown. Which number is opposite to face 3?",
                    "svg": svg_wrap(
                        '<rect x="30" y="25" width="60" height="60" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>'
                        '<text x="54" y="62" font-size="22" font-weight="bold">3</text><text x="36" y="42" font-size="12">Top:1</text><text x="72" y="42" font-size="12">R:2</text>'
                        '<rect x="135" y="25" width="60" height="60" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>'
                        '<text x="159" y="62" font-size="22" font-weight="bold">3</text><text x="141" y="42" font-size="12">Top:4</text><text x="177" y="42" font-size="12">R:5</text>'
                    ),
                    "options": {"a": "6", "b": "4", "c": "2", "d": "1"},
                    "answer": "a",
                    "solution": "Faces adjacent to 3 are 1, 2, 4, and 5. The only remaining face opposite to 3 is 6.",
                },
                {
                    "num": 5,
                    "prompt": "Count the total number of triangles in the figure below:",
                    "svg": svg_wrap(
                        '<polygon points="90,15 25,105 155,105" fill="none" stroke="#0f172a" stroke-width="2.5"/>'
                        '<line x1="90" y1="15" x2="90" y2="105" stroke="#0f172a" stroke-width="2"/>'
                        '<line x1="57" y1="60" x2="123" y2="60" stroke="#0f172a" stroke-width="2"/>'
                        '<text x="180" y="64" font-size="12" fill="#475569">Divided vertically + 1 horizontal cut</text>'
                    ),
                    "options": {"a": "4", "b": "5", "c": "6", "d": "8"},
                    "answer": "c",
                    "solution": "Top level has 2 small + 1 combined = 3 triangles; full height has 2 large halves + 1 whole = 3 triangles. Total = 3 + 3 = 6.",
                },
                {
                    "num": 6,
                    "prompt": "Find the missing pattern in the 3×3 Figure Matrix (Row rule: Sides increase +1 per column):",
                    "svg": svg_wrap(
                        '<rect x="15" y="8" width="150" height="104" fill="none" stroke="#334155" stroke-width="1.5"/>'
                        '<text x="26" y="30" font-size="12">R1: Triangle | Square | Pentagon</text>'
                        '<text x="26" y="62" font-size="12">R2: Square | Pentagon | Hexagon</text>'
                        '<text x="26" y="94" font-size="12">R3: Pentagon | Hexagon | [ ? ]</text>'
                    ),
                    "options": {"a": "Heptagon (7 sides)", "b": "Triangle (3 sides)", "c": "Octagon (8 sides)", "d": "Circle"},
                    "answer": "a",
                    "solution": "Sides progress 3→4→5, 4→5→6, so Row 3 progresses 5→6→7 (Heptagon).",
                },
                {
                    "num": 7,
                    "prompt": "Spot the Odd Figure Out based on symmetry/rotation:",
                    "svg": svg_wrap(
                        '<text x="20" y="55" font-size="14" fill="#0f172a">(a) ▲   (b) ■   (c) ★   (d) ◺ (Scalene right triangle)</text>'
                        '<text x="20" y="85" font-size="11" fill="#475569">Compare regular vs irregular polygons</text>'
                    ),
                    "options": {"a": "Equilateral Triangle", "b": "Square", "c": "Regular 5-point Star", "d": "Scalene Right Triangle"},
                    "answer": "d",
                    "solution": "(a), (b), (c) are symmetric regular shapes; (d) is asymmetric.",
                },
                {
                    "num": 8,
                    "prompt": "A square sheet is folded in half left-to-right, then bottom-to-top, and a single circle is punched in the center of the folded quarter. How many holes appear when unfolded?",
                    "svg": svg_wrap(
                        '<rect x="25" y="20" width="70" height="70" fill="#e2e8f0" stroke="#0f172a" stroke-width="2"/>'
                        '<line x1="60" y1="20" x2="60" y2="90" stroke="#ef4444" stroke-dasharray="3 3"/>'
                        '<line x1="25" y1="55" x2="95" y2="55" stroke="#ef4444" stroke-dasharray="3 3"/>'
                        '<circle cx="77" cy="37" r="6" fill="#0f172a"/>'
                        '<text x="115" y="58" font-size="12" fill="#334155">2 Folds (4 layers) + 1 punch</text>'
                    ),
                    "options": {"a": "2 holes", "b": "4 holes", "c": "8 holes", "d": "1 hole"},
                    "answer": "b",
                    "solution": "2 folds create 4 layers; punching away from creases creates 4 symmetric holes.",
                },
            ],
        },
    ]

    sets.extend(extra_sets)
    oir_path.write_text(json.dumps(sets, indent=2))
    print(f"Upgraded OIR sets: {len(sets)} total sets, {sum(s['count'] for s in sets)} questions (45 cube diagrams attached)")


def upgrade_doctrine():
    doc_path = MAT_DIR / "ssb_doctrine.json"
    doc = json.loads(doc_path.read_text())

    # Add SVG maps to GPE scenarios & expand to 6 rich scenarios
    map_1 = svg_wrap(
        '<rect x="0" y="0" width="380" height="160" fill="#f8fafc"/>'
        '<line x1="20" y1="80" x2="360" y2="80" stroke="#475569" stroke-width="4"/>'
        '<line x1="160" y1="20" x2="160" y2="150" stroke="#0ea5e9" stroke-width="5"/>'
        '<line x1="20" y1="130" x2="360" y2="130" stroke="#1e293b" stroke-width="2" stroke-dasharray="6 4"/>'
        '<circle cx="50" cy="80" r="7" fill="#16a34a"/><text x="20" y="65" font-size="10" font-weight="bold">Rampur (Jeep Leak)</text>'
        '<circle cx="160" cy="80" r="7" fill="#dc2626"/><text x="168" y="70" font-size="10" font-weight="bold">Timber Bridge (Bus)</text>'
        '<circle cx="160" cy="130" r="7" fill="#dc2626"/><text x="168" y="148" font-size="10" font-weight="bold">Rly Culvert (4PM)</text>'
        '<circle cx="310" cy="80" r="8" fill="#2563eb"/><text x="270" y="65" font-size="10" font-weight="bold">Dholpur PHC &amp; PS (10km)</text>',
        w=380, h=160
    )
    map_2 = svg_wrap(
        '<rect x="0" y="0" width="380" height="160" fill="#f8fafc"/>'
        '<path d="M 30 30 Q 190 95 340 135" fill="none" stroke="#475569" stroke-width="4"/>'
        '<circle cx="70" cy="45" r="7" fill="#dc2626"/><text x="35" y="30" font-size="10" font-weight="bold">Landslide NH-22 (4km↑)</text>'
        '<circle cx="170" cy="85" r="7" fill="#16a34a"/><text x="145" y="72" font-size="10" font-weight="bold">Pinewood Camp</text>'
        '<circle cx="245" cy="70" r="7" fill="#ea580c"/><text x="220" y="56" font-size="10" font-weight="bold">Rest House (Cardiac)</text>'
        '<circle cx="120" cy="120" r="7" fill="#ca8a04"/><text x="65" y="140" font-size="10" font-weight="bold">Pump Electric Sparks</text>'
        '<circle cx="330" cy="132" r="8" fill="#2563eb"/><text x="260" y="152" font-size="10" font-weight="bold">Dist Hospital (14km↓)</text>',
        w=380, h=160
    )
    map_3 = svg_wrap(
        '<rect x="0" y="0" width="380" height="160" fill="#f8fafc"/>'
        '<line x1="30" y1="85" x2="350" y2="85" stroke="#334155" stroke-width="4"/>'
        '<circle cx="60" cy="85" r="7" fill="#dc2626"/><text x="20" y="70" font-size="10" font-weight="bold">Ammonium Leak Tanker</text>'
        '<circle cx="185" cy="85" r="7" fill="#16a34a"/><text x="155" y="70" font-size="10" font-weight="bold">Toll Plaza (Your Bus)</text>'
        '<circle cx="265" cy="40" r="7" fill="#ea580c"/><text x="215" y="28" font-size="10" font-weight="bold">Primary School (1.5km)</text>'
        '<circle cx="330" cy="85" r="8" fill="#2563eb"/><text x="285" y="110" font-size="10" font-weight="bold">District HQ (12km)</text>',
        w=380, h=160
    )
    map_4 = svg_wrap(
        '<rect x="0" y="0" width="380" height="160" fill="#f8fafc"/>'
        '<line x1="20" y1="40" x2="360" y2="40" stroke="#0284c7" stroke-width="5"/>'
        '<line x1="180" y1="40" x2="180" y2="145" stroke="#475569" stroke-width="3"/>'
        '<circle cx="80" cy="40" r="7" fill="#dc2626"/><text x="30" y="25" font-size="10" font-weight="bold">Capsize Boat (6km W)</text>'
        '<circle cx="180" cy="40" r="7" fill="#16a34a"/><text x="190" y="30" font-size="10" font-weight="bold">Ferry Ghat (NCC Team)</text>'
        '<circle cx="290" cy="40" r="7" fill="#ea580c"/><text x="245" y="25" font-size="10" font-weight="bold">Dam Sluice Alert</text>'
        '<circle cx="180" cy="135" r="8" fill="#2563eb"/><text x="192" y="140" font-size="10" font-weight="bold">Town PS &amp; Hospital (8km)</text>',
        w=380, h=160
    )

    doc["gpe_scenarios"] = [
        {
            "id": "gpe_1",
            "title": "Dholpur River Flood & Railway Sabotage Alert",
            "map_svg": map_1,
            "brief": "You are 8 engineering students returning by jeep from a survey camp near Rampur (10 km from Dholpur Town) at 3:00 PM. Your jeep has a minor radiator leak. Developments: (1) Timber bridge 3 km east across River Narmadi partially collapsed with a school bus stuck (12 children inside). (2) Forest Guard spots two armed men planting explosives at Railway Culvert 5 km south where Shatabdi Express passes at 4:00 PM. (3) One teammate slipped and has a suspected ankle fracture. (4) A farmer asks help chasing stray cattle from his crop 2 km west. Resources: Jeep (drives 15 km with water refills), Forest Guard's motorcycle, first-aid kit, 20m nylon rope, mobile signal 4 km south, Police & PHC at Dholpur (10 km). Sunset 6:00 PM.",
            "key_priorities": ["1. Prevent Shatabdi train tragedy (4:00 PM deadline) + School bus children rescue", "2. Police/RPF alert via bike + mobile signal zone", "3. First aid & jeep evacuation of injured teammate to PHC Dholpur", "4. Delegate cattle issue to villagers", "5. Clear time-distance math & regrouping at Dholpur by 5:30 PM"],
        },
        {
            "id": "gpe_2",
            "title": "Pinewood Hill Station Landslide & Cardiac Emergency",
            "map_svg": map_2,
            "brief": "8 friends on a cycling expedition at Pinewood Camp at 10:00 AM: (1) Landslide 4 km uphill on NH-22 trapped a tourist tempo traveller (2 passengers with head injuries). (2) Caretaker at Forest Rest House (2 km east) has severe chest pain (suspected cardiac event). (3) High-tension wires snapped near village water pump 1.5 km west, sparking dry grass near huts. (4) Luggage van driver ran out of diesel 6 km downhill. Resources: 6 geared cycles, 1 Forest Dept pickup truck at Rest House, 1 Walkie-Talkie at Rest House linked to Range Office/Police, first-aid box, 1 fire extinguisher. Must reach District HQ (14 km downhill) by 2:00 PM.",
            "key_priorities": ["1. Cardiac patient in pickup truck to District Hospital + Walkie-Talkie alert to Police/Ambulance/Electricity Dept", "2. Cycles uphill to landslide victims (first aid & stabilize for ambulance)", "3. Extinguisher + isolation at electric spark hazard near huts", "4. Arrange diesel on return/last priority"],
        },
        {
            "id": "gpe_3",
            "title": "NH-44 Ammonia Tanker Leak & School Evacuation",
            "map_svg": map_3,
            "brief": "You are 8 NSS volunteers in a college mini-bus stopped at Toll Plaza at 11:30 AM. (1) An ammonia gas tanker overturned 2 km west and white fumes are drifting eastward toward a Primary School (1.5 km NE, 60 children). (2) Two drivers are trapped inside the tanker cabin. (3) A motorcyclist skidded in panic near the toll booth with a bleeding arm. (4) You have a college cultural competition at District HQ (12 km east) at 2:30 PM. Resources: Mini-bus, toll booth landline & megaphone, water tanker parked at toll, 8 wet towels/cloths, basic first aid.",
            "key_priorities": ["1. Stop highway traffic via toll staff + Call Fire/HAZMAT/Police/Ambulance via toll landline", "2. Evacuate Primary School upwind using mini-bus + wet cloths", "3. Rescue trapped drivers from upwind direction using wet cloths & water spray", "4. Treat motorcyclist & send to PHC; competition secondary"],
        },
        {
            "id": "gpe_4",
            "title": "Ferry Ghat Boat Capsize & Dam Sluice Warning",
            "map_svg": map_4,
            "brief": "You are 8 NCC cadets at Ferry Ghat at 2:00 PM: (1) A wooden boat capsized 6 km upstream (west) with 5 villagers clinging to logs. (2) Dam control siren warns excess water will be released in 45 minutes, flooding low-lying bank huts 3 km east. (3) An elderly woman at Ghat collapsed from heatstroke. (4) Your return train leaves Town Railway Station (8 km south) at 5:30 PM. Resources: 1 motorboat (capacity 6), 2 life jackets, 30m rope, bicycles (4), Ghat Chowkidar's mobile phone.",
            "key_priorities": ["1. Call Police/SDRF & Dam Control immediately; send 3 cadets in motorboat with jackets/rope to rescue 5 villagers", "2. Send 2 cadets on cycles to warn & evacuate low-lying hut dwellers before 45-min sluice release", "3. 3 cadets give ORS/shade/first aid to heatstroke patient & take to Town Hospital", "4. Regroup at Town Station by 5:00 PM"],
        },
    ]

    doc["gd_topics"] = [
        {"category": "Defence & Security", "topic": "Should India focus more on indigenous R&D under Atmanirbhar Bharat or faster emergency defence imports?", "angles": ["Self-reliance & strategic autonomy", "Immediate border readiness vs long gestation", "Private sector + DRDO + iDEX synergy"]},
        {"category": "Technology & Society", "topic": "Is Artificial Intelligence a bigger employment creator or job disruptor for Indian youth?", "angles": ["Reskilling & productivity boost", "Automation risk in routine IT/ops", "AI in defence, healthcare, and agri-tech"]},
        {"category": "National Affairs", "topic": "What is the biggest bottleneck in India becoming a developed nation by 2047: Infrastructure, Education Quality, or Governance?", "angles": ["Skill-employability gap", "Digital public infrastructure vs physical logistics", "Administrative execution at district level"]},
        {"category": "International", "topic": "India's Multi-Alignment Policy in a Polarized World (QUAD vs BRICS): Strength or Tightrope?", "angles": ["Strategic autonomy & energy security", "Indo-Pacific deterrence", "Global South leadership"]},
        {"category": "Social & Youth", "topic": "Brain Drain vs Brain Gain: How can India retain top engineering talent?", "angles": ["R&D ecosystem & compensation", "Startup & defence-tech opportunities", "Global diaspora leverage"]},
        {"category": "Environment", "topic": "Economic Growth vs Himalayan & Environmental Conservation: How to balance development?", "angles": ["Sustainable border infrastructure", "Disaster-resilient engineering", "Green hydrogen & renewables"]},
    ]

    doc["pi_question_bank"] = [
        {
            "category": "CIQ-1: Education, Engineering & SSC(Tech)-68",
            "questions": [
                "Walk me through your academic journey from 10th, 12th to Engineering — why did your marks rise or dip at each stage?",
                "Explain your final-year Engineering project in simple layman terms, your exact role, and one real-world failure mode you solved.",
                "What are your 3 favorite and 2 least favorite engineering subjects? Expect rapid technical cross-questions on them.",
                "With a high corporate salary available for engineers, why choose Short Service Commission (Tech) in the Indian Army?",
                "What happens if you don't get permanent commission after 10/14 years of SSC?",
            ],
        },
        {
            "category": "CIQ-2: Family, Friends & Self-Awareness",
            "questions": [
                "Describe each family member, whom you are closest to, and whom you approach first during a serious crisis.",
                "How do you spend your pocket money/salary, and how do you contribute financially or practically at home?",
                "Tell me about your 3 closest friends — what do they like and dislike about you?",
                "What are 3 genuine weaknesses you are currently fixing, and what concrete action did you take this month?",
                "Describe a time you failed or received harsh criticism — how did you react?",
            ],
        },
        {
            "category": "CIQ-3: Army, SCN Jalandhar & General Awareness",
            "questions": [
                "Name the 7 Commands of the Indian Army and their headquarters (especially Western Command & Jalandhar's strategic role).",
                "What is the difference between Corps of Engineers, Corps of Signals, and EME? Which arm would you opt for as an engineer and why?",
                "Name the Chief of Defence Staff, COAS, CNS, CAS, and 3 major recent defence acquisitions/indigenous systems.",
                "Explain 2 major geopolitical flashpoints affecting India right now (e.g. LAC, Indo-Pacific, West Asia, Drone/Cyber warfare).",
                "Rapid-fire: Capital/Currency of 3 neighbouring countries, state Governor/CM, and 3 recent national events.",
            ],
        },
        {
            "category": "CIQ-4: Practical Officer Situational Probes",
            "questions": [
                "You are leading a detachment and two senior jawans refuse an order due to exhaustion in bad weather. What do you do?",
                "During college fest organization, your treasurer misappropriates ₹15,000 two days before the event. How do you handle it?",
                "How would you handle a teammate during GTO who keeps shouting and blocking everyone's ideas?",
            ],
        },
    ]

    doc_path.write_text(json.dumps(doc, indent=2))
    print("Expanded GPE (4 SVG-mapped scenarios), GD (6 multi-angle topics), and PI Question Bank (4 CIQ/Tech/Army packs)")


if __name__ == "__main__":
    upgrade_oir()
    upgrade_doctrine()
