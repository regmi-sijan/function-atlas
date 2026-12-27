#!/bin/bash
# Double-click this file to use Function atlas with ChatGPT inside it. Close the window it opens to stop it.
cd "$(dirname "$0")" || exit 1
for node in "$(command -v node)" /opt/homebrew/bin/node /usr/local/bin/node /opt/homebrew/opt/node*/bin/node /usr/local/opt/node*/bin/node "$HOME"/.nvm/versions/node/*/bin/node "$HOME/.volta/bin/node"; do
  # A copy of Node.js that is too old, or broken, is passed over quietly.
  if [ -x "$node" ] && { "$node" -e 'process.exit(parseInt(process.versions.node) >= 18 ? 0 : 1)'; } 2>/dev/null; then exec "$node" helper.mjs; fi
done
echo "Function atlas needs Node.js 18 or newer. Get it from https://nodejs.org, then open this file again."
read -n 1 -s -r -p "Press any key to close this window."
