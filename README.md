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

Fin de séance : `terraform -chdir=infra-kapsule plan -destroy -out=suppression.tfplan` puis `terraform -chdir=infra-kapsule apply suppression.tfplan`.

## Notes de test (Windows, LoL, OBS 32)

- Le spectateur ne peut charger une partie qu'environ 3 min après son début (délai spectateur), et plus du tout une fois
  qu'elle est finie (Riot la liste encore quelques minutes). Dans ces deux cas, le jeu affiche « Chargement des données spectateur
  impossible » : l'agent coupe alors OBS et passe la session en erreur.
- `/lol-gameflow/v1/watch/launch` avec les arguments du brief fonctionne. `/lol-spectator/v1/spectate/launch` renvoie une erreur 500 côté Riot.
