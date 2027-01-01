#!/bin/bash
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
label="local.zametno.session"
domain="gui/$(id -u)"
instance=$(node --input-type=module -e "import {instance} from './identity.mjs';console.log(instance)")
health() { /usr/bin/curl -fsS --max-time 2 http://127.0.0.1:53780/api/health 2>/dev/null | /usr/bin/grep -q "$instance"; }
if ! health; then
  # Do not stop or replace a registered session merely because a health probe timed out.
  previous_label=$(node --input-type=module -e "import {readFileSync} from 'node:fs';try{const s=readFileSync('.session/server.plist','utf8');const label=s.match(/<key>Label<\/key>\s*<string>([a-zA-Z0-9._-]+)<\/string>/)?.[1];if(label)console.log(label)}catch{}")
  if [ -n "$previous_label" ] && /bin/launchctl print "$domain/$previous_label" >/dev/null 2>&1; then
    echo 'Уже есть зарегистрированная сессия Zametno. Дождитесь её ответа или остановите вручную после сохранения дефектов.' >&2; exit 1
  fi
  mkdir -p .session
  node_path=$(command -v node)
  /usr/bin/python3 - "$PWD" "$node_path" "$label" <<'PY'
import sys, plistlib, pathlib
root, node, label=sys.argv[1:]; p=pathlib.Path(root)/'.session'/'server.plist'
with p.open('wb') as f: plistlib.dump({'Label':label,'ProgramArguments':[node,str(pathlib.Path(root)/'server.mjs')],'WorkingDirectory':root,'RunAtLoad':True,'KeepAlive':True,'ThrottleInterval':5,'StandardOutPath':str(pathlib.Path(root)/'.session'/'stdout.log'),'StandardErrorPath':str(pathlib.Path(root)/'.session'/'stderr.log')},f)
PY
  # launchd may still be unloading the previous service after bootout.
  for attempt in {1..20}; do
    if /bin/launchctl bootstrap "$domain" "$PWD/.session/server.plist" 2>"$PWD/.session/bootstrap.log"; then break; fi
    if health; then break; fi
    if [ "$attempt" = 20 ]; then cat "$PWD/.session/bootstrap.log" >&2; exit 1; fi
    sleep .2
  done
  for n in {1..30}; do health && break; sleep .25; done
fi
if ! health; then echo 'Не удалось запустить Zametno. Проверь .session/stderr.log.'; exit 1; fi
printf 'Zametno: http://127.0.0.1:53780/\n'
if [ "${1:-}" != '--no-open' ]; then /usr/bin/open http://127.0.0.1:53780/ || true; fi
