#!/bin/bash
set -e
cd "$(dirname "$0")"
domain="gui/$(id -u)"
# A prior registered session can still be active during a rename. Read its exact
# label from the project-owned plist; refuse unrelated launchd jobs.
label=$(/usr/bin/python3 - "$PWD" <<'PY'
import os, pathlib, plistlib, re, sys
root=pathlib.Path(sys.argv[1]).resolve(); source=root/'.session'/'server.plist'
if not source.exists(): sys.exit(0)
with source.open('rb') as f: spec=plistlib.load(f)
label=spec.get('Label',''); args=spec.get('ProgramArguments',[])
if not re.fullmatch(r'[A-Za-z0-9._-]+',label) or len(args)!=2: sys.exit(1)
if pathlib.Path(spec.get('WorkingDirectory','')).resolve()!=root or pathlib.Path(args[1]).resolve()!=root/'server.mjs': sys.exit(1)
print(label)
PY
)
if [ -n "$label" ]; then
  info=$(/bin/launchctl print "$domain/$label" 2>/dev/null || true)
  if [ -n "$info" ]; then
    printf '%s\n' "$info" | /usr/bin/grep -Fq "path = $PWD/.session/server.plist" || { echo 'Сессия не принадлежит этому проекту.' >&2; exit 1; }
    /bin/launchctl bootout "$domain/$label"
  fi
fi
