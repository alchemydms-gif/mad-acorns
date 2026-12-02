#!/usr/bin/env bash
set -euo pipefail

[ ! -d '/agent/repos/mad-acorns' ] || cd '/agent/repos/mad-acorns' || exit $?

export PATH="/usr/local/bin:${PATH}"
hash -r
export SUPABASE_TELEMETRY_DISABLED=1
export SUPABASE_NO_UPDATE_NOTIFIER=1
export SUPABASE_YES=1

if [ ! -f package.json ] || [ ! -f supabase/config.jsonc ]; then
  echo "mad-acorns app is not on this revision; nothing to start."
  exit 0
fi

if [ ! -d node_modules/next ]; then
  echo "Dependencies are not installed. Run npm ci in /agent/repos/mad-acorns." >&2
  exit 1
fi

if curl -fsS "http://127.0.0.1:3000/api/health" >/dev/null 2>&1; then
  echo "Mad Acorns is already running."
  exit 0
fi

start_log="$(mktemp)"
if ! npx supabase start --runtime native --eager >"$start_log" 2>&1; then
  sed -E 's/(KEY|TOKEN|SECRET|PASSWORD)[^,}]*/\1 redacted/g' "$start_log" >&2
  rm -f "$start_log"
  exit 1
fi
rm -f "$start_log"
echo "Supabase stack is ready."

umask 077
node <<'NODE'
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const raw = execFileSync("npx", ["supabase", "status", "--env"], { encoding: "utf8" });
const env = JSON.parse(raw.slice(raw.indexOf("{")));
const url = env.API_URL;
const key = env.ANON_KEY || env.PUBLISHABLE_KEY;
if (!url || !key) {
  console.error("supabase status did not include an API URL and key.");
  process.exit(1);
}

const lines = [
  `NEXT_PUBLIC_SUPABASE_URL=${url}`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=${key}`,
];
if (process.env.OPENROUTER_API_KEY) {
  lines.push(`OPENROUTER_API_KEY=${process.env.OPENROUTER_API_KEY}`);
}
if (process.env.OPENROUTER_MODEL) {
  lines.push(`OPENROUTER_MODEL=${process.env.OPENROUTER_MODEL}`);
}
fs.writeFileSync(".env.local", `${lines.join("\n")}\n`, { mode: 0o600 });
NODE

exec npm run dev
