#!/usr/bin/env bash
# Writes dist/agent.env: the .env of the stream PCs, filled with the cluster's API address and AGENT_TOKEN.
# On each stream PC: git clone, save this file as agent\.env, double-click agent\LANCER-AGENT.bat.
# Run it again after recreating the cluster. The file holds AGENT_TOKEN: give it only to the team.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
export KUBECONFIG=${KUBECONFIG:-$ROOT/kubeconfig}

IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="ExternalIP")].address}')
TOKEN=$(kubectl -n lol get secret lolwatch -o jsonpath='{.data.AGENT_TOKEN}' | base64 -d)
[ -n "$IP" ] && [ -n "$TOKEN" ] || { echo "Cluster injoignable ou secret lolwatch absent." >&2; exit 1; }
API_URL="http://$IP:30080"
curl -sf -m 10 "$API_URL/health" >/dev/null || echo "Attention : $API_URL/health ne répond pas." >&2

mkdir -p "$ROOT/dist"
rm -rf "$ROOT/dist/lolwatch-pc-stream" "$ROOT/dist/lolwatch-pc-stream.zip"
# AGENT_NAME = Windows computer name. No OBS password: the agent configures OBS itself.
printf '%s\r\n' \
  "API_URL=$API_URL" \
  "AGENT_TOKEN=$TOKEN" \
  'OBS_WS_URL=ws://127.0.0.1:4455' \
  'VIDEO_WIDTH=1280' 'VIDEO_HEIGHT=720' 'VIDEO_FPS=30' 'VIDEO_KBPS=3000' > "$ROOT/dist/agent.env"
echo "Prêt : $ROOT/dist/agent.env (API $API_URL)"
echo "Sur chaque PC de stream : enregistrer ce fichier sous agent\\.env dans le clone, puis double-cliquer sur agent\\LANCER-AGENT.bat."
