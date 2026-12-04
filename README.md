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

## Suite du brief

Héberger : VM décrite avec Terraform qui lance ce `docker-compose.yml`, `HOST_IP` = IP publique.
Ports : 3000/tcp, 8889/tcp, 8189/tcp+udp.
