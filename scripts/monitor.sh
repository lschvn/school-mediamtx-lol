#!/usr/bin/env bash
# Admin console on this Mac: opens Grafana (dashboard LoL Watch) and Prometheus, prints the Grafana
# password, then shows every 10 s the connected stream PCs, the HPAs and the pods. Ctrl+C closes everything.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
export KUBECONFIG=${KUBECONFIG:-$ROOT/kubeconfig}

IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="ExternalIP")].address}')
API_URL="http://$IP:30080"
PASS=$(kubectl -n obs get secret mon-grafana -o jsonpath='{.data.admin-password}' | base64 -d)

kubectl -n obs port-forward svc/mon-grafana 3000:80 >/dev/null 2>&1 &
PF1=$!
kubectl -n obs port-forward svc/prometheus-operated 9090:9090 >/dev/null 2>&1 &
PF2=$!
trap 'kill $PF1 $PF2 2>/dev/null' EXIT
sleep 3
open "http://localhost:3000/d/lol-watch/lol-watch" 2>/dev/null || true

while true; do
  clear
  echo "App web / API : $API_URL"
  echo "Grafana       : http://localhost:3000/d/lol-watch/lol-watch   (admin / $PASS)"
  echo "Prometheus    : http://localhost:9090"
  echo
  echo "== PC de stream connectés =="
  curl -s -m 5 "$API_URL/api/agents" | python3 -c '
import json, sys
try:
    agents = json.load(sys.stdin)
except Exception:
    print("  API injoignable"); sys.exit()
agents = agents.get("agents", agents) if isinstance(agents, dict) else agents
if not agents: print("  aucun")
for a in agents:
    state = "en ligne" if a.get("online") else "hors ligne"
    busy = "diffuse " + a["sessionId"] if a.get("sessionId") else "libre"
    name = a.get("name") or a.get("id")
    print(f"  {name:<24} {state:<10} {busy}")
'
  echo
  echo "== Autoscaling ==" ; kubectl -n lol get hpa
  echo
  echo "== Pods ==" ; kubectl -n lol get pods -o wide | awk '{print $1, $2, $3, $7}' | column -t
  echo
  echo "== Nœuds ==" ; kubectl get nodes -o wide | awk '{print $1, $2, $7}' | column -t
  echo
  echo "(Ctrl+C pour quitter)"
  sleep 10
done
