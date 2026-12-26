#!/bin/bash
# Runs the whole demo: make fake data, fit it, smooth it, then show the report.
set -e

OUT=${1:-output}
EVENTS=5000

# Print a message with the time in front.
log() {
  local message=$1
  echo "[$(date +%H:%M:%S)] $message"
}

# Stop early if a program we need is not installed.
need() {
  local program=$1
  if ! command -v "$program" > /dev/null; then
    log "Missing program: $program"
    exit 1
  fi
}

need python3
need root
mkdir -p "$OUT"

log "Making events"
python3 make_events.py --events "$EVENTS" --out "$OUT/masses.csv"

log "Fitting the peak"
root -l -b -q "macros/fit_peak.C(\"$OUT/masses.csv\")"

if command -v matlab > /dev/null; then
  log "Smoothing the spectrum"
  matlab -batch "run('matlab/smooth_spectrum.m')"
fi

log "Starting the report server"
java server/ReportServer.java "$OUT"
