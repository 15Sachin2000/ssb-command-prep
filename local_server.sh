#!/usr/bin/env bash
set -euo pipefail
cd /Users/sachinkanyal/Documents/repo/ssb-command-prep
PORT="${1:-8765}"
echo "Starting SSB Command Prep (Unified Vercel Build) at http://127.0.0.1:${PORT} ..."
python3 -m http.server "$PORT" --bind 127.0.0.1
