#!/usr/bin/env bash
# Builds the stream-PC agent as standalone executables (no Node.js needed on the PC):
#   dist/agent/LoLWatch-Agent-windows.exe, LoLWatch-Agent-mac-arm64 (Apple Silicon), LoLWatch-Agent-mac-x64 (Intel)
# API_URL and AGENT_TOKEN of the running cluster are baked in: give them only to the team, rebuild after
# recreating the cluster. OBS needs no setup: the agent configures it on the first launch.
# Needs bun (brew install oven-sh/bun/bun) and access to the cluster (kubeconfig).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
export KUBECONFIG=${KUBECONFIG:-$ROOT/kubeconfig}

IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="ExternalIP")].address}')
TOKEN=$(kubectl -n lol get secret lolwatch -o jsonpath='{.data.AGENT_TOKEN}' | base64 -d)
[ -n "$IP" ] && [ -n "$TOKEN" ] || { echo "Cluster injoignable ou secret lolwatch absent." >&2; exit 1; }
API_URL="http://$IP:30080"

OUT=$ROOT/dist/agent
rm -rf "$OUT" && mkdir -p "$OUT"
for t in windows-x64:LoLWatch-Agent-windows.exe darwin-arm64:LoLWatch-Agent-mac-arm64 darwin-x64:LoLWatch-Agent-mac-x64; do
  bun build "$ROOT/agent/src/agent.ts" --compile --minify --target="bun-${t%%:*}" \
    --define "LOLWATCH_API_URL=\"$API_URL\"" --define "LOLWATCH_AGENT_TOKEN=\"$TOKEN\"" \
    --outfile "$OUT/${t#*:}" >/dev/null
done
# macOS refuses unsigned downloads: an ad-hoc signature lets it run after "Open" from the right-click menu.
for f in "$OUT"/LoLWatch-Agent-mac-*; do codesign --force --sign - "$f" 2>/dev/null || true; done
ls -lh "$OUT" | awk 'NR>1 {print $5, $9}'
echo "API intégrée : $API_URL"
