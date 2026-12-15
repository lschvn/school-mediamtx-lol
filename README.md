# LoL Watch Mobile

Regarder en direct, depuis son téléphone, la partie de League of Legends d'un ami.

Le client LoL n'existe pas sur mobile. Un **PC de stream** lance donc le mode spectateur, OBS filme la fenêtre
du jeu et l'envoie à un relais vidéo **MediaMTX** dans le cloud, et le **téléphone** lit la vidéo en WebRTC.

> Projet M2 DFS / Infrastructure : un service autoscalable sur Scaleway (Terraform, Kubernetes Kapsule,
> Prometheus, Grafana).

```
  Téléphone                    Cloud Scaleway (Kubernetes)                     PC de stream (Windows)
 ┌──────────────┐   HTTP    ┌──────────────────────────────┐   ordres   ┌──────────────────────────┐
 │ App / navig. │ ────────▶ │ API  (Riot, sessions, amis)  │ ─────────▶ │ agent                    │
 │ « Regarder » │           │   └─ PostgreSQL              │            │  ├─ LoL : mode spectateur│
 │              │   WebRTC  │ MediaMTX (relais vidéo)      │    WHIP    │  └─ OBS : capture + envoi│
 │ Lecteur  ◀───┼───────────┤                              │ ◀───────── │                          │
 └──────────────┘           │ Prometheus + Grafana         │            └──────────────────────────┘
                            └──────────────────────────────┘
                                         ▲
                                         │ kubectl, Grafana
                                  Poste admin (Mac)
```

---

## Sommaire

1. [Qui fait quoi](#1-qui-fait-quoi)
2. [Utiliser le service (cluster déjà en ligne)](#2-utiliser-le-service-cluster-déjà-en-ligne)
3. [Déployer le cluster depuis zéro](#3-déployer-le-cluster-depuis-zéro)
4. [Comment ça monte en charge](#4-comment-ça-monte-en-charge)
5. [Fin de séance : tout supprimer](#5-fin-de-séance--tout-supprimer)
6. [Dépannage](#6-dépannage)
7. [Référence](#7-référence)
8. [Correspondance avec le sujet (PDF)](#8-correspondance-avec-le-sujet-pdf)

---

## 1. Qui fait quoi

| Rôle | Machine | Ce qu'il fait |
|---|---|---|
| **Admin** | Un Mac (ou PC) | Crée le cluster, déploie l'app, distribue le `.env` des PC de stream, regarde Grafana. Seul à avoir les accès Scaleway et Kubernetes. |
| **PC de stream** | Windows ou Mac avec LoL + OBS | Fait tourner **un agent**. Son compte Riot doit être **ami** avec les joueurs regardés (règle Riot). Quand quelqu'un clique sur « Regarder », l'API lui confie la partie : il lance le spectateur et diffuse. Un PC = une partie à la fois. |
| **Spectateur** | Téléphone ou navigateur | Ouvre l'app, ajoute ses amis (`Pseudo#TAG`) et regarde ceux qui sont « Live ». Rien à installer. |

---

## 2. Utiliser le service (cluster déjà en ligne)

### Admin : préparer et surveiller

```bash
./scripts/env-agent.sh     # crée dist/agent.env (adresse de l'API + AGENT_TOKEN déjà remplis)
./scripts/monitor.sh       # ouvre Grafana et affiche les PC connectés, l'autoscaling, les pods
```

- Envoie `dist/agent.env` aux PC de stream de l'équipe, **et à personne d'autre** : il contient le jeton des agents.
- `monitor.sh` affiche l'adresse de l'app, le mot de passe Grafana (utilisateur `admin`) et se rafraîchit toutes les
  10 s. `Ctrl+C` pour quitter.

### PC de stream, version la plus simple : télécharger l'agent

Aucune installation (ni Node.js, ni git) : un seul fichier à lancer.

| Système | Téléchargement |
|---|---|
| Windows | [LoLWatch-Agent-windows.exe](https://github.com/lschvn/school-mediamtx-lol/releases/download/agent-v1.2.1/LoLWatch-Agent-windows.exe) |
| Mac Apple Silicon (M1 à M4) | [LoLWatch-Agent-mac-arm64](https://github.com/lschvn/school-mediamtx-lol/releases/download/agent-v1.2.1/LoLWatch-Agent-mac-arm64) |
| Mac Intel | [LoLWatch-Agent-mac-x64](https://github.com/lschvn/school-mediamtx-lol/releases/download/agent-v1.2.1/LoLWatch-Agent-mac-x64) |

1. Installer [OBS](https://obsproject.com) 30 ou plus. Pas besoin de l'ouvrir : l'agent s'occupe de tout.
2. Lancer le client LoL et se connecter, avec un compte **ami** des joueurs à regarder (voir plus bas).
3. Double-cliquer sur l'agent. Au premier lancement, il demande :
   l'**adresse de l'API** et le **jeton des agents**, donnés par l'admin (les deux premières lignes de
   `dist/agent.env`, voir ci-dessus).

   Les réponses sont gardées dans `~/.lolwatch-agent.env` : supprimer ce fichier pour tout redemander (par exemple
   après une recréation du cluster).

**OBS se configure tout seul.** Si OBS n'a jamais été ouvert sur ce PC, l'agent crée sa configuration de départ
(sans l'assistant de premier lancement ni la fenêtre de mise à jour). Ensuite, à chaque démarrage, il active le serveur WebSocket d'OBS (port 4455, avec un mot de passe
qu'il génère et relit), met la sortie en mode *Simple*, puis lance OBS (ou le relance s'il était ouvert et qu'il fallait
changer un réglage). Pendant une diffusion, il crée la scène « LoL Watch » qui capture le jeu (capture de jeu sous Windows, capture de
l'application sous macOS) et règle
720p, 30 i/s, 3 000 kb/s et l'envoi WHIP. Personne n'a à ouvrir les menus d'OBS. `OBS_SETUP=0` désactive ce
comportement (il faut alors activer le WebSocket à la main et renseigner `OBS_WS_PASSWORD`).

- **Windows** : SmartScreen peut afficher « Windows a protégé votre ordinateur » → *Informations complémentaires* →
  *Exécuter quand même*.
- **Mac** : dans le Terminal, `chmod +x LoLWatch-Agent-mac-arm64`, puis clic droit → *Ouvrir* → *Ouvrir* la première
  fois (l'exécutable n'est pas signé par Apple). Si macOS refuse encore :
  `xattr -d com.apple.quarantine LoLWatch-Agent-mac-arm64`.
  À la première diffusion, macOS demande d'autoriser OBS à **enregistrer l'écran** (Réglages Système →
  Confidentialité et sécurité → Enregistrement de l'écran et de l'audio système → OBS), puis de relancer OBS.
- **Compte Riot du PC de stream** : Riot n'autorise plus le mode spectateur que sur les parties des **amis en ligne**
  du compte connecté au client LoL. Ajouter en ami, sur ce compte, les joueurs que l'équipe veut regarder.

Le repo est public : ces exécutables ne contiennent **ni adresse ni jeton**. Pour en publier une nouvelle version :
`git tag agent-v1.2.2 && git push origin agent-v1.2.2` (GitHub Actions les construit et les attache à la Release),
puis remplacer `agent-v1.2.1` par le nouveau tag dans les liens ci-dessus.
Pour un usage interne, `./scripts/build-agent.sh` construit des exécutables avec l'adresse et le jeton du cluster
déjà intégrés, dans `dist/agent/` : à ne jamais publier.

### PC de stream, depuis le code (Windows)

**Une seule fois :**

1. Installer [OBS](https://obsproject.com) 30 ou plus (pas besoin de l'ouvrir).
2. Sur le compte Riot de ce PC, ajouter en ami les joueurs à regarder.
3. Récupérer le projet et le `.env` :
   ```
   git clone https://github.com/lschvn/school-mediamtx-lol.git
   ```
   Enregistrer le fichier reçu de l'admin dans `school-mediamtx-lol\agent\` sous le nom **`.env`**
   (attention, pas `.env.txt`).

**À chaque fois :**

1. Lancer le client League of Legends et se connecter.
2. Double-cliquer sur **`agent\LANCER-AGENT.bat`** et laisser la fenêtre ouverte.

S'il ne trouve pas Node.js 23.6 ou plus (même si un Node plus ancien ou nvm passe en premier), il installe la
version LTS tout seul. Ensuite il ne pose plus de question. Le PC apparaît sous son nom Windows, et l'agent redémarre tout seul s'il s'arrête.

### Spectateur

Ouvrir l'adresse de l'app (`http://IP_DU_NŒUD:30080`, affichée par `monitor.sh`), ajouter un ami avec `Pseudo#TAG`.
Quand il est en partie, il passe **Live** : un tap lance la diffusion et le lecteur. On peut aussi scanner le QR code
d'une session.

> Le mode spectateur de Riot n'accepte une partie qu'environ **3 minutes après son début**, et seulement si le joueur
> est **ami** avec le compte Riot connecté sur le PC de stream.

---

## 3. Déployer le cluster depuis zéro

Tout se fait depuis le poste admin. Compter environ 20 minutes, dont 10 d'attente pour le cluster.

### 3.1 Outils

```bash
brew install hashicorp/tap/terraform helm scw kubectl                       # Mac
winget install Hashicorp.Terraform Helm.Helm Kubernetes.kubectl Git.Git    # Windows
```

Il faut aussi Docker (Docker Desktop ou OrbStack) démarré. Sous Windows, lancer les commandes `bash` de ce README
et les scripts de `scripts/` dans **Git Bash**. Sans `scw`, se connecter au registre avec la *Secret key* :
`echo -n "$SCW_SECRET_KEY" | docker login rg.fr-par.scw.cloud -u nologin --password-stdin` (en PowerShell, le
retour à la ligne ajouté au mot de passe fait échouer la connexion).

### 3.2 Identifiants Scaleway

1. Console Scaleway → **IAM → API keys → Generate API key**, avec le projet du TP par défaut.
2. Dans un terminal :
   ```bash
   scw init
   ```
   Coller la *Secret key*, puis l'*Access key* **de la même clé**, puis choisir l'organisation et le projet.
3. Vérifier : `scw k8s version list` doit afficher des versions.

Droits nécessaires sur le projet : `KubernetesFullAccess`, `PrivateNetworksFullAccess`,
`RelationalDatabasesFullAccess`, `ContainerRegistryFullAccess`, `InstancesFullAccess`.

### 3.3 Créer le cluster (Terraform)

```bash
cd infra-kapsule
cp terraform.tfvars.example terraform.tfvars    # equipe = votre nom d'équipe, version_k8s = scw k8s version list
terraform init
terraform plan -out=creation.tfplan             # relire : uniquement des créations
terraform apply creation.tfplan                 # ~10 min
terraform output -raw kubeconfig > ../kubeconfig
cd ..
```

Ça crée : un réseau privé, le cluster Kapsule, un pool de 1 à 3 workers, une base PostgreSQL privée, un registre
d'images et les règles du pare-feu (30080, 8889, 8189).

### 3.4 Déployer l'application

```bash
export KUBECONFIG=$PWD/kubeconfig
kubectl get nodes -o wide                       # 1 nœud Ready avec une EXTERNAL-IP

# Image de l'API
REGISTRY=$(terraform -chdir=infra-kapsule output -raw registry)
scw registry login
docker buildx build --platform linux/amd64 -t $REGISTRY/lol-api:tp3 --push api
#  → même tag que dans k8s/api.yaml (à changer à chaque nouvelle image) ; adapter aussi le registre
#    s'il n'est pas rg.fr-par.scw.cloud/lol-ianis

# Namespace et secret (k8s/secret.yaml est ignoré par git)
kubectl create namespace lol
kubectl config set-context --current --namespace=lol
cat > k8s/secret.yaml <<EOF
apiVersion: v1
kind: Secret
metadata: {name: lolwatch, namespace: lol}
type: Opaque
stringData:
  RIOT_API_KEY: "RGAPI-a-remplacer"
  AGENT_TOKEN: "$(openssl rand -hex 24)"
  DATABASE_URL: "$(terraform -chdir=infra-kapsule output -raw database_url)"
EOF

# API, relais MediaMTX, autoscaling CPU
kubectl apply -f k8s/secret.yaml -f k8s/rbac.yaml -f k8s/mediamtx.yaml -f k8s/api.yaml -f k8s/hpa-api.yaml
kubectl rollout status deployment/api
curl http://IP_DU_NŒUD:30080/health             # → 200
```

**Clé Riot** : en créer une sur [developer.riotgames.com](https://developer.riotgames.com) (elle expire toutes les
24 h), la mettre à la place de `RGAPI-a-remplacer` dans `k8s/secret.yaml`, puis :

```bash
kubectl apply -f k8s/secret.yaml && kubectl rollout restart deployment/api
```

### 3.5 Supervision (Prometheus, Grafana, Adapter)

```bash
helm repo add pc https://prometheus-community.github.io/helm-charts && helm repo update

# Prometheus + Grafana. Grafana est public sur http://IP_DU_NŒUD:30300 : son mot de passe admin est
# tiré au hasard ici (jamais le mot de passe par défaut du chart) et affiché par ./scripts/monitor.sh
kubectl create namespace obs
kubectl -n obs create secret generic grafana-admin --from-literal=admin-user=admin   --from-literal=admin-password="$(openssl rand -hex 12)"
helm upgrade --install mon pc/kube-prometheus-stack -n obs --create-namespace \
  --version 96.2.1 -f k8s/prometheus-values.yaml --wait

# Métriques des relais, règle de débit, dashboard Grafana
kubectl apply -f k8s/podmonitor.yaml -f k8s/debit.yaml -f k8s/dashboard.yaml

# Prometheus Adapter + autoscaling vidéo
helm upgrade --install adapt pc/prometheus-adapter -n obs --version 5.4.4 -f k8s/adapter-values.yaml --wait
kubectl apply -f k8s/hpa-video.yaml
```

Vérifier :

```bash
kubectl get hpa                                 # api: cpu x%/60%   mediamtx: 0/4M
kubectl get --raw "/apis/custom.metrics.k8s.io/v1beta1/namespaces/lol/pods/*/lol_relay_bps"
./scripts/monitor.sh                            # dashboard « LoL Watch » dans Grafana
```

C'est prêt : passer à la [section 2](#2-utiliser-le-service-cluster-déjà-en-ligne) (`./scripts/env-agent.sh`).

---

## 4. Comment ça monte en charge

| Quoi | Déclencheur | Effet | Fichier |
|---|---|---|---|
| **Pods API** | CPU moyen > 60 % | 1 à 6 copies de l'API, qui partagent PostgreSQL | `k8s/hpa-api.yaml` |
| **Relais vidéo** | Débit sortant moyen > 4 Mbit/s par relais | 1 à 3 relais MediaMTX, jamais retirés automatiquement | `k8s/hpa-video.yaml` |
| **Machines** | Un relais ne trouve pas de place (un relais par machine) | Kapsule ajoute un worker, jusqu'à 3 | `infra-kapsule/main.tf` |

Chaque session garde son relais du début à la fin : l'API choisit le relais prêt le moins chargé et donne à OBS et
au téléphone l'IP publique de **sa** machine.

Le débit vient de Prometheus (`lol_relay_bps` = 8 × variation de `paths_outbound_bytes`, en bit/s), que Prometheus
Adapter rend lisible par Kubernetes. Ajuster le seuil `4M` d'après le débit observé dans Grafana.

**Tester l'autoscaling de l'API :**

```bash
docker run --rm -i -e URL=http://IP_DU_NŒUD:30080/api/load grafana/k6 run - < k8s/charge.js
kubectl get hpa -w                              # dans un autre terminal
```

**Tester l'autoscaling vidéo :** lancer assez de lectures pour dépasser le seuil, puis suivre
`kubectl get pods -l app=mediamtx -o wide -w` et `kubectl get nodes -w`. Le 2e relais reste *Pending* le temps que
le nouveau worker arrive (quelques minutes).

---

## 5. Fin de séance : tout supprimer

**Obligatoire** : le cluster, les machines et la base coûtent de l'argent tant qu'ils existent.

1. Exporter le dashboard Grafana (JSON) et les captures utiles.
2. Supprimer :
   ```bash
   export KUBECONFIG=$PWD/kubeconfig
   kubectl -n lol delete hpa api mediamtx
   helm uninstall adapt mon -n obs
   kubectl delete namespace lol obs
   terraform -chdir=infra-kapsule plan -destroy -out=fin.plan
   terraform -chdir=infra-kapsule apply fin.plan
   terraform -chdir=infra-kapsule state list   # doit être vide
   ```
3. Dans la console Scaleway, vérifier qu'il ne reste ni cluster, ni base, ni IP à votre nom, puis supprimer la clé
   d'API du TP (IAM → API keys).

Après une recréation, l'IP et le `AGENT_TOKEN` changent : relancer `./scripts/env-agent.sh` et renvoyer le `.env`.

---

## 6. Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| « Fichier agent\\.env introuvable » | Le `.env` n'est pas au bon endroit, ou s'appelle `.env.txt` | Le placer dans `agent\` sous le nom exact `.env` |
| « Le client League of Legends n’est pas lancé » | LoL pas lancé, ou installé ailleurs | Lancer LoL. Sinon ajouter `LOL_DIR=D:\...\League of Legends` dans `agent\.env` |
| « OBS est introuvable » | OBS pas installé, ou installé ailleurs | Installer OBS 30+ (dossier par défaut), relancer l'agent |
| OBS se ferme et se rouvre au démarrage de l'agent | Normal la première fois | L'agent active le serveur WebSocket et le mode Simple, puis relance OBS |
| « The API refused AGENT_TOKEN » | Le cluster a été recréé | Récupérer le nouveau `.env` auprès de l'admin |
| « … n’est pas dans les amis du compte Riot du PC de stream » | Le joueur n'est pas ami avec le compte Riot connecté au client LoL du PC de stream | L'ajouter en ami sur ce compte (règle Riot), puis relancer « Regarder » |
| « Riot a refusé le mode spectateur » | Riot a refusé la partie malgré tout (boîte « Échec de la connexion au serveur Spectateur ») | L'agent coupe OBS, ferme le jeu et libère le PC tout seul. Réessayer dans un instant |
| « Lancement du spectateur » pendant 2 à 3 min | Délai imposé par Riot avant d'ouvrir le spectateur | Normal, attendre |
| « Chargement des données spectateur impossible » | Partie commencée il y a moins de 3 min, ou déjà finie | Attendre quelques minutes, ou choisir une partie en cours |
| Aucun ami n'apparaît « Live » | Clé Riot absente ou expirée (24 h) | Mettre une nouvelle clé dans `k8s/secret.yaml` (voir 3.4) |
| La vidéo ne s'affiche pas sur le téléphone | Ports bloqués | Vérifier que 8889/tcp et 8189/udp sont ouverts (`infra-kapsule/firewall.tf`) |
| `scw` : « API key does not exist » | Secret key et Access key de deux clés différentes | Refaire `scw init` avec les deux valeurs **d'une même** clé |

---

## 7. Référence

### Arborescence

| Dossier / fichier | Rôle |
|---|---|
| `api/` | API + app web (Node, sans framework) : API Riot, amis, sessions, ordres aux agents, liens WHIP/WHEP, QR code. Style : `api/src/invade.css` (design system Invade, vert « nightly », thème sombre) |
| `agent/` | Agent des PC de stream : mode spectateur via la LCU, pilotage d'OBS, envoi WHIP. Lanceur `LANCER-AGENT.bat` |
| `mobile/` | App Expo (amis « Live », lecteur) : `cd mobile && npm install && npx expo start` |
| `infra-kapsule/` | Terraform du cluster Kubernetes (réseau privé, Kapsule, pool autoscalé, PostgreSQL, registre, pare-feu) |
| `k8s/` | Manifestes : API, relais MediaMTX, droits, HPA, supervision, valeurs Helm |
| `scripts/` | `build-agent.sh` (agent en exécutable Windows/Mac), `env-agent.sh` (le `.env` des PC de stream), `monitor.sh` (console admin) |
| `infra/` | Variante simple : une seule VM avec Docker Compose (voir plus bas) |
| `docker-compose.yml` | API + MediaMTX en local ou sur la VM |
| `docs/`, `design/` | Brief du projet et maquettes |

### Fichiers de supervision (`k8s/`)

| Fichier | Rôle |
|---|---|
| `prometheus-values.yaml` | Valeurs Helm de `kube-prometheus-stack` 96.2.1 (sans Alertmanager) |
| `podmonitor.yaml` | Prometheus lit les métriques de chaque relais (port 9998, interne) toutes les 15 s |
| `debit.yaml` | Règle `lol_relay_bps` : débit sortant par relais en bit/s, 0 au repos |
| `dashboard.yaml`, `grafana-dashboard.json` | Dashboard « LoL Watch » : CPU de l'API, débit par relais, pods API disponibles. Couleurs Invade : courbes vertes, Grafana en thème sombre |
| `adapter-values.yaml` | Valeurs Helm de `prometheus-adapter` 5.4.4 : expose `lol_relay_bps` à Kubernetes |
| `hpa-api.yaml`, `hpa-video.yaml` | Autoscaling de l'API (CPU) et des relais (débit) |

### Routes de l'API

| Méthode | Route | |
|---|---|---|
| GET | `/api/players/{Pseudo%23TAG}/live` | Le joueur est-il en partie ? |
| GET / POST | `/api/friends` `{riotId}` | Amis avec statut en direct / ajouter |
| DELETE | `/api/friends/{puuid}` | Retirer un ami |
| POST | `/api/sessions` `{riotId}` ou `{puuid}` | Regarder une partie (réutilise la session si déjà diffusée) |
| GET | `/api/sessions/{id}` | Statut, `publishing`, URLs WHIP / WHEP / lecteur |
| GET | `/api/sessions/{id}/qr.svg` | QR code vers la page de lecture |
| DELETE | `/api/sessions/{id}` | Arrêter (OBS coupé, spectateur fermé) |
| GET | `/api/agents` | PC de stream connectés |
| GET | `/`, `/invade.css` | App web et sa feuille de style (lien versionné par empreinte, mise en cache 1 h) |
| | `/api/agent/register`, `/api/agent/{id}/commands`, `/api/agent/{id}/events` | Canal des agents (en-tête `X-Agent-Token`) |

Les recherches de partie sont en cache 30 s, les limites de Riot (429) sont respectées, la clé spectateur n'est
envoyée qu'à l'agent, et les sessions dont la partie est finie se terminent toutes seules.

### Lancer en local (sans cloud)

```bash
cp .env.example .env            # HOST_IP (IP du PC sur le réseau), RIOT_API_KEY, AGENT_TOKEN
docker compose up -d --build    # app web sur http://HOST_IP:3000
```

Agent à la main (Node ≥ 23.6) : `cd agent`, copier `.env.example` en `.env`, puis `npm start`.
`AGENT_DRY_RUN=1` teste la chaîne sans LoL ni OBS.

### Variante une seule VM (`infra/`)

Une VM Scaleway DEV1-M avec Docker Compose, configurée par cloud-init (clé SSH, Docker, clone du dépôt, `.env`).
Identifiants dans `SCW_*`, secrets dans `TF_VAR_riot_api_key` et `TF_VAR_agent_token`, puis dans `infra/` :
`terraform init`, `plan -out=creation.tfplan`, `apply creation.tfplan`. L'app est sur `http://IP_PUBLIQUE`
(et `:3000` pour l'agent). Même règle : `terraform plan -destroy` puis `apply` en fin de séance.

### Tests

```bash
cd api && npm install && npm test
cd agent && npm install && npm test
# Tests à deux instances de l'API sur PostgreSQL :
docker run -d --rm --name lol-pg -e POSTGRES_PASSWORD=test -p 5433:5432 postgres:16-alpine
cd api && TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:5433/postgres npm test
```

### Notes (Windows, LoL, OBS)

- Testé le 14/12/2026 sur Windows 11, client LoL du jour, OBS 32.2.2 (y compris en partant d'un OBS jamais ouvert),
  cluster Kapsule 1.37.4. macOS : code relu, pas testé sur une vraie machine.
- Riot n'autorise plus le mode spectateur que sur les parties des amis en ligne du compte connecté. L'appel du
  brief (`/lol-gameflow/v1/watch/launch` avec la clé d'observateur de l'API Riot publique) est désormais refusé,
  même pour un ami : le jeu affiche « Échec de la connexion au serveur Spectateur ». L'agent fait donc comme le
  client : il cherche le joueur dans la liste d'amis (`/lol-chat/v1/friends`), prend la `spectatorKey` de sa
  présence et lance `/lol-spectator/v1/spectate/launch`. Testé le 14/12/2026 sur la partie d'un ami : image reçue
  dans le lecteur, arrêt puis relance OK.
- Selon les parties, Riot applique un délai de 2 à 3 minutes avant l'ouverture du spectateur : l'agent attend
  jusqu'à 6 minutes.
- Pour quitter, l'agent ferme le jeu puis appelle `/lol-gameflow/v1/spectate/quit` (sinon le client reste en
  « Reconnect » et refuse le spectateur suivant).
- Si le spectateur ne peut pas charger la partie (fenêtre fermée, ou boîte d'erreur de Riot sous Windows dans les
  3 premières minutes), l'agent coupe OBS, ferme le jeu et passe la session en erreur.

---

## 8. Correspondance avec le sujet (PDF)

| Diapo | Demandé | Où | Vérifié |
|---|---|---|---|
| 2 | OBS → MediaMTX en WHIP, lecteur WebRTC | `docker-compose.yml` | Lecture navigateur (local et réseau local) |
| 3-6 | Agent : partie via l'API Riot, spectateur via la LCU, ordres en ligne, scène OBS, 720p 30 i/s 3 000 kb/s, QR code | `agent/`, `api/` | Chaîne complète jusqu'au relais, arrêt automatique |
| 11-17 | VM Scaleway avec Terraform, cloud-init, Compose, destruction | `infra/` | Déployée puis détruite (clé SSH par cloud-init et SSD local : pas de droits IAM ni Block Storage) |
| 19-20 | Cluster Kapsule, kubeconfig, registre | `infra-kapsule/` | Cluster créé, image poussée |
| 21-22 | Deployment API, PostgreSQL privé, NodePort 30080, session gardée au remplacement du pod | `k8s/api.yaml`, `api/src/pgstore.ts` | Oui |
| 23-24 | Relais MediaMTX : hostPort, anti-affinité, IP publique du nœud, relais attribué par session | `k8s/mediamtx.yaml`, `api/src/relays.ts` | Oui (2 sessions sur 2 relais : test automatique seulement) |
| 25-27 | HPA CPU 60 %, 1 à 6 pods, charge k6 sur un calcul local | `k8s/hpa-api.yaml`, `k8s/charge.js`, `/api/load` | 1 → 6 pods, 0 erreur, retour à 1 |
| 29-32 | Prometheus et Grafana (Helm), PodMonitor, dashboard à 3 panneaux | `k8s/prometheus-values.yaml`, `podmonitor.yaml`, `dashboard.yaml` | Oui |
| 34-36 | Règle `lol_relay_bps`, Prometheus Adapter, métrique lisible par Kubernetes | `k8s/debit.yaml`, `adapter-values.yaml` | Oui |
| 37 | HPA vidéo à 4 Mbit/s, sans descente automatique | `k8s/hpa-video.yaml` | 9 Mbit/s → 3 relais |
| 39 | Pool de 1 à 3 workers, autoscaler Kapsule | `infra-kapsule/main.tf` | 2 nœuds ajoutés en 2 min, 3 relais sur 3 machines |
| 40 | Export du dashboard et destruction | `k8s/grafana-dashboard.json`, section 5 | Oui, rien ne reste sur Scaleway
