# school-mediamtx-lol

Projet d'école : diffusion en direct d'une partie de League of Legends vers une app mobile.

- `docker-compose.yml` : serveur relais [MediaMTX](https://github.com/bluenviron/mediamtx) (WebRTC/WHEP, RTSP, HLS, API de contrôle)
- `mobile/` : app Expo (React Native) qui se connecte au relais et lit le flux en WebRTC (WHEP)
- `design/` : maquettes des écrans

## Lancer

```bash
cp .env.example .env   # mettre l'IP LAN de la machine
docker compose up -d
cd mobile && npm install && npx expo start
```
