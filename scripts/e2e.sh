#!/usr/bin/env bash
# Runs the browser tests. On WSL/Linux without the Chromium system libraries it
# fetches them into .sys-libs/ (no root needed).
set -euo pipefail
cd "$(dirname "$0")/.."
LIBS="$PWD/.sys-libs/root/usr/lib/x86_64-linux-gnu"
if ! ldconfig -p 2>/dev/null | grep -q 'libnss3\.so' && [ ! -f "$LIBS/libnss3.so" ]; then
  mkdir -p .sys-libs/deb
  (cd .sys-libs/deb && apt-get download libnspr4 libnss3 libasound2t64 && for f in *.deb; do dpkg -x "$f" ../root; done)
fi
[ -d "$LIBS" ] && export LD_LIBRARY_PATH="$LIBS${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
exec npx playwright test "$@"
