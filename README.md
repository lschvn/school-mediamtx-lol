# school-mediamtx-lol — LoL Watch Mobile

Projet M2 DFS / Infrastructure : regarder en direct, depuis son téléphone, la partie de League of Legends d'un ami.
Le client LoL n'existe pas sur mobile : un PC lance le mode spectateur, OBS filme la fenêtre du jeu et
l'envoie à MediaMTX (WHIP), et le téléphone lit le flux en WebRTC (WHEP).

```
 Téléphone (app Expo / navigateur)        Serveur                                  PC Windows
  Liste d'amis + « Regarder »  ──HTTP──▶  api/  (Riot API, sessions)  ◀──long poll── agent/
                                            │ Riot ID → PUUID → partie en cours        │ LCU : lance le spectateur
                                            ▼   (gameId + clé spectateur)             ▼ OBS : capture + WHIP
  Lecteur WebRTC  ◀────────WHEP──────────  MediaMTX  ◀───────────WHIP───────────────  OBS
```

| Dossier | Rôle |
|---|---|
| `api/` | API + app web (Node, sans framework) : statut en direct via l'API Riot, liste d'amis, une session par partie regardée, ordres au PC agent, liens WHIP/WHEP et QR code. |
| `agent/` | À lancer sur le PC avec LoL + OBS : lance/quitte le spectateur via la LCU (`lockfile`), configure OBS (scène, 720p30, débit, WHIP) et diffuse. |
| `mobile/` | App Expo : amis avec statut « Live », un tap lance la diffusion et le lecteur. |
| `docker-compose.yml` | MediaMTX + API. |
| `design/` | Maquettes. |

## 1. Serveur (MediaMTX + API)

```bash
cp .env.example .env     # HOST_IP, RIOT_API_KEY, AGENT_TOKEN
docker compose up -d --build
```

App web : `http://HOST_IP:3000`. Clé Riot : https://developer.riotgames.com (expire toutes les 24 h).
`AGENT_TOKEN` : secret partagé avec l'agent (`openssl rand -hex 24`).

## 2. Agent sur le PC (Windows, Node ≥ 23.6)

1. OBS 30+ : *Outils → Paramètres du serveur WebSocket* → activer (4455). *Sortie → Mode : Simple*.
2. Lancer le client LoL et se connecter.
3. `cd agent`, copier `.env.example` en `.env` (API_URL, AGENT_TOKEN, OBS_WS_PASSWORD), puis `npm install && npm start`.

`AGENT_DRY_RUN=1` teste la chaîne sans LoL ni OBS.

## 3. App mobile

```bash
cd mobile && npm install && npx expo start
```

*Watch my friends* → ajouter `Pseudo#TAG` → quand l'ami est en partie il passe « Live » → tap pour regarder.

## API

| Méthode | Route | |
|---|---|---|
| GET | `/api/players/{Pseudo%23TAG}/live` | Le joueur est-il en partie ? |
| GET / POST | `/api/friends` `{riotId}` | Amis avec statut en direct / ajouter |
| DELETE | `/api/friends/{puuid}` | Retirer un ami |
| POST | `/api/sessions` `{riotId}` ou `{puuid}` | Regarder une partie (réutilise la session si déjà diffusée) |
| GET | `/api/sessions/{id}` | Statut + `publishing` (MediaMTX) + URLs WHIP/WHEP/lecteur |
| GET | `/api/sessions/{id}/qr.svg` | QR code vers `http://HOST:8889/session-xxx` |
| DELETE | `/api/sessions/{id}` | Arrêter (OBS coupé, spectateur fermé) |
| GET | `/api/agents` | PC agents connectés |
| | `/api/agent/register`, `/api/agent/{id}/commands`, `/api/agent/{id}/events` | Canal de l'agent (`X-Agent-Token`) |

- Recherches de partie en cache 30 s, 429 de Riot respectés.
- La clé spectateur n'est envoyée qu'à l'agent.
- Les sessions dont la partie est finie sont terminées automatiquement.

## Tests

```bash
cd api && npm install && npm test
cd agent && npm install && npm test
```

## Déploiement (Scaleway + Terraform)

`infra/` décrit une VM Linux (DEV1-M, Ubuntu Noble, SSD local 40 Go), son IP publique et un security group
(22 depuis l'IP admin ; 80, 3000, 8889, 8189 tcp et 8189 udp). Au démarrage, cloud-init installe la clé SSH de l'équipe,
Docker, clone ce dépôt, écrit le `.env` (`HOST_IP` = IP publique) et lance `docker compose up -d --build`
(l'app web est aussi publiée sur le port 80).

```powershell
# Identifiants Scaleway (Console > IAM > API keys) dans la session PowerShell
$env:SCW_ACCESS_KEY = "..." ; $env:SCW_SECRET_KEY = "..."
$env:SCW_DEFAULT_PROJECT_ID = "..." ; $env:SCW_DEFAULT_ORGANIZATION_ID = "..."
# Secrets de l'app, jamais dans git
$env:TF_VAR_riot_api_key = "RGAPI-..." ; $env:TF_VAR_agent_token = "..."

ssh-keygen -t ed25519 -f $HOME\.ssh\lolwatch_ed25519
cd infra
copy terraform.tfvars.example terraform.tfvars   # team_id, admin_cidr (curl.exe -4 ifconfig.me)/32, clé .pub
terraform init
terraform fmt ; terraform validate
terraform plan -out=creation.tfplan               # relire avant d'appliquer : ça coûte de l'argent
terraform apply creation.tfplan
terraform output                                  # public_ip, web_url, api_url, mediamtx_base_url
```

Ensuite, dans `agent/.env` : `API_URL` = la valeur de `api_url`, puis relancer l'agent. Dans l'app mobile, régler l'adresse API
sur la même URL. Contrôles : `terraform plan` doit afficher *No changes* ; sur la VM (`ssh root@IP`),
`ssh -i ~/.ssh/lolwatch_ed25519 ubuntu@IP`, puis `cloud-init status --wait`, `cd /opt/lol && docker compose ps` et `docker compose logs --tail=50`.

Droits IAM nécessaires sur le projet : `InstancesFullAccess` suffit. Le disque SBS proposé par le cours demande aussi
`BlockStorageFullAccess`, et la ressource `scaleway_iam_ssh_key` un droit IAM : on les évite (SSD local, clé SSH posée par cloud-init).

La clé Riot de dev expire toutes les 24 h : la mettre à jour dans `/opt/lol/.env` sur la VM puis `docker compose up -d`.

**En fin de séance, obligatoire :**

```powershell
terraform plan -destroy -out=suppression.tfplan
terraform apply suppression.tfplan
terraform state list   # doit être vide
```

## Kubernetes (Scaleway Kapsule)

L'API est répliquée (Deployment + HPA). Tous ses pods partagent PostgreSQL : sessions, amis, agents et file d'ordres
des agents (`DATABASE_URL`). Un relais MediaMTX tourne par worker et publie 8889/tcp et 8189/udp sur le nœud.
Chaque session garde son relais : l'API choisit le pod MediaMTX prêt le moins chargé (`RELAYS=kubernetes`)
et donne à OBS et au téléphone l'IP publique de son nœud.

Droits IAM sur le projet : `KubernetesFullAccess`, `PrivateNetworksFullAccess`, `RelationalDatabasesFullAccess`,
`ContainerRegistryFullAccess`.

```powershell
# 1. Cluster, worker, PostgreSQL privé, registre
cd infra-kapsule
copy terraform.tfvars.example terraform.tfvars    # equipe, version_k8s
terraform init ; terraform validate
terraform plan -out=creation.tfplan ; terraform apply creation.tfplan
terraform output -raw kubeconfig > ..\kubeconfig   # ignoré par git
cd ..

# 2. Accès au cluster
$env:KUBECONFIG = (Resolve-Path .\kubeconfig).Path
kubectl get nodes -o wide
kubectl create namespace lol
kubectl config set-context --current --namespace=lol

# 3. Image de l'API dans le registre (namespace public : pas d'imagePullSecrets)
$image = "$(terraform -chdir=infra-kapsule output -raw registry)/lol-api:tp1"
$env:SCW_SECRET_KEY | docker login rg.fr-par.scw.cloud -u nologin --password-stdin
docker buildx build --platform linux/amd64 -t $image --push api

# 4. Secret (copier k8s/secret.example.yaml en k8s/secret.yaml, ignoré par git)
#    DATABASE_URL = terraform -chdir=infra-kapsule output -raw database_url
kubectl apply -f k8s/secret.yaml -f k8s/rbac.yaml -f k8s/mediamtx.yaml -f k8s/api.yaml -f k8s/hpa-api.yaml
kubectl rollout status deployment/api ; kubectl get pods -o wide ; kubectl get hpa
```

App web et `API_URL` de l'agent : `http://IP_DU_NŒUD:30080`. `infra-kapsule/firewall.tf` ouvre dans le groupe de sécurité des nœuds 30080/tcp,
8889/tcp et 8189/udp+tcp (Kapsule bloque tout le trafic entrant par défaut).

Test de charge (HPA) : `docker run --rm -i -e URL=http://IP_DU_NŒUD:30080/api/load grafana/k6 run - < k8s/charge.js`,
et dans un autre terminal `kubectl get hpa -w`.

## Mode d'emploi rapide (cluster déployé)

Un Mac (ou PC) **admin** pilote le cluster et regarde Grafana. Les **PC de stream** (Windows, LoL + OBS) lancent chacun
un agent. L'API donne chaque partie à regarder à un PC libre (un PC = une partie à la fois).

**Admin, une fois le cluster prêt :**

```bash
./scripts/env-agent.sh   # écrit dist/agent.env : adresse de l'API + AGENT_TOKEN déjà remplis
./scripts/monitor.sh     # ouvre Grafana, affiche le mot de passe, les PC connectés, les HPA et les pods
```

`dist/agent.env` contient `AGENT_TOKEN` : ne le donner qu'aux PC de stream de l'équipe. Le refaire après chaque
recréation du cluster.

**Chaque PC de stream (Windows) :**

1. `git clone https://github.com/lschvn/school-mediamtx-lol.git`
2. Enregistrer le fichier reçu sous `agent\.env` (nom exact `.env`, pas `.env.txt`).
3. Lancer le client LoL, ouvrir OBS (serveur WebSocket activé, voir `agent/LISEZMOI-PC-STREAM.txt`),
   puis double-cliquer sur `agent\LANCER-AGENT.bat`.

La première fois, le lanceur installe Node.js (winget) et demande le mot de passe WebSocket d'OBS. Le nom de l'agent
est le nom du PC. Si l'agent s'arrête, il est relancé tout seul.

**Téléphones :** l'adresse de l'app (`http://IP_DU_NŒUD:30080`) ou le QR code d'une session.

## Supervision et autoscaling vidéo (Prometheus, Grafana, Adapter)

Prometheus collecte le CPU de l'API et le débit sortant de chaque relais MediaMTX. Prometheus Adapter expose ce débit
(`lol_relay_bps`, en bit/s) à Kubernetes : le HPA `mediamtx` ajoute un relais quand il dépasse 4 Mbit/s en moyenne,
et l'autoscaler du pool Kapsule (1 à 3 workers) ajoute une VM quand ce relais reste Pending (un relais par nœud).

Versions utilisées : chart `kube-prometheus-stack` **96.2.1**, chart `prometheus-adapter` **5.4.4**.

| Fichier | Rôle |
|---|---|
| `k8s/prometheus-values.yaml` | Valeurs Helm : Alertmanager désactivé, Grafana importe les dashboards de tous les namespaces |
| `k8s/podmonitor.yaml` | Prometheus interroge chaque relais sur le port `metrics` (9998, interne au cluster) toutes les 15 s |
| `k8s/debit.yaml` | Règle `lol_relay_bps` = 8 × rate(`paths_outbound_bytes`), 0 pour un relais joignable sans spectateur |
| `k8s/dashboard.yaml` / `k8s/grafana-dashboard.json` | Dashboard Grafana : CPU API par pod, débit par relais, pods API disponibles |
| `k8s/adapter-values.yaml` | Valeurs Helm de Prometheus Adapter : `lol_relay_bps` par pod |
| `k8s/hpa-video.yaml` | HPA des relais, 1 à 3, cible 4M bit/s par pod, pas de baisse automatique |

```powershell
# 1. Prometheus + Grafana (namespace obs)
helm repo add pc https://prometheus-community.github.io/helm-charts
helm repo update
helm upgrade --install mon pc/kube-prometheus-stack -n obs --create-namespace --version 96.2.1 -f k8s/prometheus-values.yaml
kubectl get pods -n obs
kubectl -n obs port-forward svc/prometheus-operated 9090:9090      # http://localhost:9090, Status > Targets, requête up

# 2. Métriques des relais, règle de débit, dashboard
kubectl apply -f k8s/podmonitor.yaml -f k8s/debit.yaml -f k8s/dashboard.yaml
#    Prometheus : paths_outbound_bytes puis lol_relay_bps (0 au repos, > 0 pendant une lecture)

# 3. Grafana (utilisateur admin)
kubectl -n obs get secret mon-grafana -o jsonpath="{.data.admin-password}" |
  % { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_)) }
kubectl -n obs port-forward svc/mon-grafana 3000:80                # http://localhost:3000, dashboard « LoL Watch »

# 4. Prometheus Adapter, puis vérifier la métrique dans l'API Kubernetes
helm upgrade --install adapt pc/prometheus-adapter -n obs --version 5.4.4 -f k8s/adapter-values.yaml
kubectl get apiservice | Select-String custom.metrics
kubectl get --raw "/apis/custom.metrics.k8s.io/v1beta1/namespaces/lol/pods/*/lol_relay_bps"

# 5. HPA vidéo
kubectl apply -f k8s/hpa-video.yaml
kubectl get hpa mediamtx -w
```

Avec un seul worker, le deuxième relais demandé reste Pending (anti-affinité). Le pool est déjà en autoscaling
(`infra-kapsule/main.tf` : `min_size = 1`, `max_size = 3`, `ignore_changes = [size]`). Sur un cluster créé avant ce changement :

```powershell
terraform -chdir=infra-kapsule plan -out=pool.plan
terraform -chdir=infra-kapsule apply pool.plan
kubectl get nodes -w
kubectl get pods -l app=mediamtx -o wide -w     # deuxième terminal : deux relais Ready sur deux workers
```

Ouvrir ensuite une nouvelle session : l'API la place sur le relais le moins chargé, le QR code porte l'IP de l'autre worker
et le premier flux continue.

### Fin de séance

Exporter le dashboard (JSON) et les courbes, puis :

```powershell
kubectl config current-context
kubectl -n lol delete hpa api mediamtx
helm uninstall adapt mon -n obs
kubectl delete namespace lol obs
terraform -chdir=infra-kapsule plan -destroy -out=fin.plan
terraform -chdir=infra-kapsule show fin.plan
terraform -chdir=infra-kapsule apply fin.plan
terraform -chdir=infra-kapsule state list    # doit être vide
```

## Notes de test (Windows, LoL, OBS 32)

- Le spectateur ne peut charger une partie qu'environ 3 min après son début (délai spectateur), et plus du tout une fois
  qu'elle est finie (Riot la liste encore quelques minutes). Dans ces deux cas, le jeu affiche « Chargement des données spectateur
  impossible » : l'agent coupe alors OBS et passe la session en erreur.
- `/lol-gameflow/v1/watch/launch` avec les arguments du brief fonctionne. `/lol-spectator/v1/spectate/launch` renvoie une erreur 500 côté Riot.
