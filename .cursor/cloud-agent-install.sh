#!/usr/bin/env bash
set -euo pipefail

[ ! -d '/agent/repos/mad-acorns' ] || cd '/agent/repos/mad-acorns' || exit $?

export SUPABASE_TELEMETRY_DISABLED=1
export SUPABASE_NO_UPDATE_NOTIFIER=1
export SUPABASE_YES=1

NODE_VERSION=20.20.2
NODE_SHA=df770b2a6f130ed8627c9782c988fda9669fa23898329a61a871e32f965e007d

if ! /usr/local/bin/node -v 2>/dev/null | grep -qx "v${NODE_VERSION}"; then
  tmp="$(mktemp)"
  curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" -o "$tmp"
  echo "${NODE_SHA}  ${tmp}" | sha256sum -c -
  sudo tar -xJf "$tmp" -C /usr/local --strip-components=1 --no-same-owner
  rm -f "$tmp"
fi

if [ -d /usr/local/cargo/bin ]; then
  sudo ln -sfn /usr/local/bin/node /usr/local/cargo/bin/node
  sudo ln -sfn /usr/local/bin/npm /usr/local/cargo/bin/npm
  sudo ln -sfn /usr/local/bin/npx /usr/local/cargo/bin/npx
fi

echo 'export PATH="/usr/local/bin:${PATH}"' | sudo tee /etc/profile.d/node20.sh >/dev/null

export PATH="/usr/local/bin:${PATH}"
hash -r

if [ -f package-lock.json ]; then
  npm ci
fi

if [ -f supabase/config.jsonc ]; then
  npx supabase stack install --runtime native
fi
