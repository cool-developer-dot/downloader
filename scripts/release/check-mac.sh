#!/usr/bin/env bash
# Looks for the marks of the malware found on the build Mac in November 2026 (a remote-access tool hidden in npm and in
# code editors), and checks that every installed package is the one its registry signed. Only reads; changes nothing.
# Usage: bash scripts/release/check-mac.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
bad=0
warn() { echo "✘ $1" >&2; bad=1; }

[[ -e "$HOME/.node_modules" ]] && warn "$HOME/.node_modules exists: node loads code from it without asking."

# npm's own start file is a few short lines; the malware added a long one.
while IFS= read -r cli; do
  [[ -f "$cli" ]] || continue
  [[ $(wc -c < "$cli") -lt 2000 ]] || warn "$cli is far bigger than npm's own file."
done < <(ls "$HOME"/.nvm/versions/node/*/lib/node_modules/npm/lib/cli.js /opt/homebrew/lib/node_modules/npm/lib/cli.js /usr/local/lib/node_modules/npm/lib/cli.js 2>/dev/null)

for app in "/Applications/Visual Studio Code.app" "/Applications/Cursor.app" "/Applications/Claude.app"; do
  [[ -d "$app" ]] || continue
  codesign --verify --strict "$app" 2>/dev/null || warn "$app was changed after its maker signed it."
done

found=$(find node_modules -maxdepth 4 -name '*.inz*' 2>/dev/null | head -3)
[[ -z "$found" ]] || warn "Known malware file: $found"

signatures=$(npm audit signatures 2>&1) || warn "Package signatures: $(tail -3 <<<"$signatures")"

[[ $bad -eq 0 ]] && echo "✔ build computer: no known marks of tampering, package signatures verified"
exit $bad
