# Prompt à coller dans Claude Code (PC Windows)

> Ouvre Claude Code (app desktop ou `claude` dans PowerShell) dans un dossier vide, puis colle tout le bloc ci-dessous.

---

```text
Tu vas installer, tester et terminer un projet d'école sur ce PC Windows : "LoL Watch Mobile"
(regarder en direct, depuis un téléphone, la partie League of Legends d'un ami).
Repo : https://github.com/lschvn/school-mediamtx-lol

## Contexte (lis d'abord le README.md du repo et docs/BRIEF.md)

Architecture :
- api/ : API Node (TypeScript exécuté nativement, Node ≥ 23.6) + app web. Appelle l'API Riot
  (account-v1 puis spectator-v5) pour savoir si un joueur est en partie, gère des amis et des
  "sessions" (une par partie regardée), donne des ordres à l'agent, génère les liens WHIP/WHEP + QR code.
- agent/ : tourne sur CE PC. Lit C:\Riot Games\League of Legends\lockfile, appelle la LCU
  (liste d'amis puis POST /lol-spectator/v1/spectate/launch avec la spectatorKey de l'ami : l'appel /lol-gameflow/v1/watch/launch du brief est refusé par Riot depuis la règle « amis seulement ») pour lancer le spectateur, pilote OBS via obs-websocket v5
  (scène "LoL Watch", capture de la fenêtre du jeu, 1280x720@30, 3000 kb/s, sortie WHIP vers MediaMTX).
- mobile/ : app Expo qui liste les amis "Live" et lit le flux WHEP.
- docker-compose.yml : MediaMTX + API.

## Règles

- Demande-moi avant toute installation qui demande les droits admin, et dis-moi exactement quoi cliquer
  quand une étape est graphique (OBS, client LoL, Docker Desktop).
- Ne mets jamais la clé Riot, AGENT_TOKEN ou le mot de passe OBS dans git. Les .env sont ignorés : vérifie avec `git status` avant chaque commit.
- Je dois coller moi-même la clé Riot dans .env ; ne me demande pas de te l'écrire dans le chat.
- Travaille sur une branche `windows-test`, commits petits et clairs, push à la fin de chaque étape.
- Si quelque chose ne marche pas, diagnostique avec les logs (docker compose logs, sortie de l'agent,
  console navigateur) avant de changer le code. Corrige dans le repo, relance les tests.

## Étape 1 — Installer

Vérifie ce qui est déjà là, installe le reste avec winget (en me prévenant) :
- Git, Node.js ≥ 23.6 (prends la version Current, ex. `winget install OpenJS.NodeJS`), Docker Desktop (WSL2),
  OBS Studio ≥ 30 (support WHIP), League of Legends (déjà installé normalement).
Puis : clone le repo, `npm install` dans api/ et agent/, lance `npm test` dans les deux.

## Étape 2 — Configurer

1. Trouve l'IP LAN du PC (`ipconfig`, carte Wi-Fi/Ethernet active, pas les interfaces vEthernet/WSL).
2. Copie .env.example en .env à la racine : HOST_IP = cette IP, AGENT_TOKEN = un secret aléatoire que tu génères.
   Dis-moi d'aller sur https://developer.riotgames.com pour copier ma clé dans RIOT_API_KEY.
3. Ouvre les ports dans le pare-feu Windows (en me demandant) : 3000/tcp, 8889/tcp, 8189/tcp et 8189/udp.
4. OBS : guide-moi pour Outils → Paramètres du serveur WebSocket → activer, port 4455, copier le mot de passe ;
   Paramètres → Sortie → Mode de sortie : Simple.
5. Copie agent/.env.example en agent/.env : API_URL=http://<HOST_IP>:3000, même AGENT_TOKEN, OBS_WS_PASSWORD,
   vérifie que LOL_DIR contient bien le fichier lockfile quand le client est lancé.

## Étape 3 — Tester, dans cet ordre (coche chaque point, note les résultats)

1. `docker compose up -d --build` → http://localhost:3000/health renvoie {"ok":true}, la page web s'affiche.
2. Agent en AGENT_DRY_RUN=1 → la page web affiche "1 PC en ligne".
3. Riot : `GET /api/players/<Pseudo%23TAG>/live` sur mon compte → répond (live true/false).
4. OBS seul : lance l'agent sans dry run, vérifie qu'il se connecte à OBS et crée la scène "LoL Watch".
5. Test complet : je lance le client LoL et je me connecte. Ajoute dans l'app web un ami qui est EN PARTIE
   (ou un joueur challenger EUW pris sur un site de classement) → "Regarder" →
   - le spectateur s'ouvre, OBS diffuse, statut "En direct" sur la page web,
   - le QR code ouvre le lecteur sur mon téléphone (même Wi-Fi) et la vidéo s'affiche,
   - "Arrêter la diffusion" coupe OBS et ferme le spectateur.
6. App mobile : `cd mobile && npm install && npx expo start`, je scanne avec Expo Go,
   régler l'adresse API (icône serveur) sur http://<HOST_IP>:3000, "Watch my friends" → tap sur l'ami → vidéo.
7. Fin de partie : vérifie que la session passe "ended" toute seule (sweep toutes les 30 s).

Points fragiles à surveiller (le code n'a jamais tourné sur Windows avec LoL) :
- l'endpoint LCU /lol-gameflow/v1/watch/launch et le format du tableau d'arguments (voir docs/BRIEF.md) ;
  si refusé, inspecte la réponse et essaie /lol-spectator/v1/spectate/launch.
- le nom de fenêtre de la capture OBS dans agent/src/obs.ts
  ("League of Legends (TM) Client:RiotWindowClass:League of Legends.exe") : vérifie dans OBS.
- le nom du service WHIP d'OBS ("whip_custom") et les clés SetProfileParameter.
- WebRTC : si la vidéo ne s'affiche pas sur téléphone, vérifie HOST_IP et le port 8189/udp.
- "taskkill" pour quitter le spectateur.

## Étape 4 — Terminer le projet (dernière partie du brief)

"Héberger le web et MediaMTX" avec Terraform :
- Demande-moi quel cloud (celui du cours) et comment je m'authentifie ; installe Terraform.
- Dans infra/ : une VM Linux, son réseau, des règles d'accès (22, 3000, 8889, 8189 tcp+udp),
  un cloud-init qui installe Docker, clone le repo, écrit le .env (HOST_IP = IP publique, variables
  Terraform sensibles pour RIOT_API_KEY et AGENT_TOKEN) et lance `docker compose up -d --build`.
- Outputs : IP publique, URL de l'app web.
- Montre-moi `terraform plan` et attends mon accord avant `apply` (ça coûte de l'argent).
- Après apply : pointe agent/.env sur l'API cloud, refais le test complet de l'étape 3 depuis le téléphone en 4G.
- Documente dans le README (section Déploiement) et rappelle-moi `terraform destroy` à la fin.

## À la fin

Fais-moi un récap : ce qui marche (testé), ce que tu as corrigé, ce qui reste. Ouvre une PR de
`windows-test` vers `main` avec ce récap.
```
