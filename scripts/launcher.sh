#!/bin/sh
# Called only by the co-distributed wrappers; no project commands are read.
set -eu
action="$1"
shift
case "$action" in start|stop) ;; *) echo 'Unknown Zametno action' >&2; exit 1 ;; esac
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
if [ -n "${ZAMETNO_NODE:-}" ]; then
  node="$ZAMETNO_NODE"
elif [ -x "$root/../node" ] && [ -f "$root/../manifest.json" ]; then
  node="$root/../node"
elif [ -x "$root/node" ] && [ -f "$root/manifest.json" ]; then
  node="$root/node"
else
  # The preference is only for source checkouts on macOS, where the graphical
  # shell may not inherit Homebrew's PATH. Bundled installs need no PATH Node.
  if [ "$(uname -s)" = Darwin ]; then PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; export PATH; fi
  node=$(command -v node) || { echo 'Node.js 22+ is required for a source checkout. Use the complete release bundle.' >&2; exit 1; }
fi
exec "$node" "$root/scripts/session.mjs" "$action" "$@"
