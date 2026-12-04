# Brief du cours (extrait texte de infra.pdf)

```text
M2 DFS / INFRASTRUCTURE




Projet LoL Watch
Mobile


Créer un service autoscalable




                                01
Présentation du projet


LoL Watch Mobile
Création d’un service permettant de regarder une partie de LoL depuis son téléphone

 Fonctionnement classique                         LoL Watch Mobile

                    Données de
                      partie




    Serveur Riot                 Client LoL
                                                 PC Windows       Relais vidéo    Téléphone
                            Windows / macOS        LoL + OBS      Dans le cloud   Lire la vidéo


 Le client LoL n’existe pas sur                   Lancement du mode spectateur et
 mobile.                                          stream de la partie
ÉTAPE 02


L’architecture du projet
Stream du flux vidéo et lecture


Proof of Concept

01    Installer OBS et créer une scène qui capture       Notes
      l’écran
                                                         - Claude / Codex
02    Lancer MediaMTX dans un container Docker             Autorisé
      pour recevoir et diffuser le flux (réseau local)   - Tester avec un
                                                           navigateur avant
03    Envoyer la vidéo de OBS vers MediaMTX en
                                                           l’appli mobile
      utilisant WHIP
                                                         - Pas besoin de lancer
                                                           LoL pour l’instant
04    Créer une application mobile simple avec
      l’adresse du serveur, un bouton de connexion
      et un lecteur compatible WebRTC
Riot API et client LoL
Fonctionnement de l’API Riot Game et de la LCU




                  Riot API             LCU locale              Jeu LoL

                PUUID et partie     Lancer l’observation   La partie s’affiche
                    active


                Le client LoL expose une API HTTPS locale pour recevoir des
                                       commandes.

                 Les données d’accès
                        C:\Riot       à la LCU
                                Games\League of se trouvent dans le fichier:
                           Legends\lockfile
Création des bases de l’agent



Créer un programme local qui va

01        Chercher la partie en cours d’un joueur à partir de son pseudo + tag


02        Lancer ensuite le mode spectateur avec la LCU


03        Quitter le mode spectateur sur demande

  # 1. Récupérer le PUUID du joueur
  curl.exe "https://europe.api.riotgames.com/riot/account/v1/accounts/by-riot-id/PSEUDO/TAG" -H "X-Riot-Token: CLE_API_RIOT"

  # 2. Récupérer sa partie en cours sur EUW
  curl.exe "https://euw1.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/PUUID" -H "X-Riot-Token: CLE_API_RIOT"

  # 3. Demander au client local de lancer le mode spectateur
  @'
  [
     "spectator spectator.euw1.lol.pvp.net:8080 CLE_SPECTATEUR GAME_ID EUW1",
     "-UseRads",
     "-GameBaseDir=.."
  ]
  '@ | curl.exe -k -u "riot:MOT_DE_PASSE_LCU" -X POST "https://127.0.0.1:PORT_LCU/lol-gameflow/v1/watch/launch" -H "Content-Type: application/json" --data-binary "@-"-w "HTTP %
  {http_code}\n"
Configurer OBS pour LoL et l’inclure dans l’agent



Modifier l’agent pour fonctionner en ligne

01     Modifier l’agent pour recevoir des ordres pour lancer le mode spectateur avec en
       entrée seulement un GameID et sa clé.


02     Déporter la recherche du GameId et de la clé sur une app web qui enverra les
       informations à l’agent

03     Modifier OBS pour créer une scene qui capture la fenetre du jeu

04     Fixer une résolution, une fréquence et un débit

05     Tester…
Générer les liens de diffusion et le QR code de lecture


Rendre l’agente dynamique
01     Modifier l’application web pour créer un identifiant unique pour chaque
       observation et conserver l’adresse du serveur MediaMTX utilisé.


02     Construire les adresses du flux avec ce même identifiant :
       • Publication OBS : /session-123/whip
       • Lecture WebRTC : /session-123/whep

03     Transmettre l’adresse WHIP à l’agent, en complément du GameID et de la clé
       spectateur. L’agent configure automatiquement la destination OBS et démarre la
       diffusion.
04     Afficher un QR code dans l’application web contenant le lien vers la page de
       lecture MediaMTX : http://ADRESSE_MEDIAMTX:8889/session-123

05     Scanner le QR code avec un téléphone et vérifier que la partie s’affiche dans son
       navigateur
COMPRENDRE


Terraform
Infrastructure as Code (IaC) : décrire, versionner et gérer des ressources par API.



    Fichiers .tf              Terraform                 Providers                 Ressources
    Langage HCL             Compare, planifie            Plugins vers           VM, réseaux, bases
    État souhaité             et applique            les API des services        et autres services

State (.tfstate)          Relie les éléments du code aux ressources réellement créées.



init                      plan                      apply                     destroy
Installer les providers   Prévoir les               Créer ou modifier         Supprimer les
                          changements                                         ressources gérées


Versionner les choix             Reproduire un environnement            Relire avant d’appliquer
                                                                                                      09
EXEMPLE


Créer un conteneur Nginx
Un serveur web local, sans compte cloud. Docker et Terraform sont installés.

main.tf (provider Docker préparé)

 resource "docker_image" "web" {
   name = "nginx:alpine"
 }                                                                 Terraform

 resource "docker_container" "web" {
   name = "demo-web"
   image = docker_image.web.image_id
                                                                 Conteneur Nginx
   ports {                                                     Port 80 dans le conteneur
     internal = 80
     external = 8080
   }
 }                                                                Port 8080 sur le PC

                                                        http://localhost:8080

init, puis plan, puis apply                           Si je remplace 8080 par 8081 ?
                                                                                           10
À VOUS DE JOUER
                                                                                    110 min
Héberger le web et MediaMTX
Objectif : déployer notre version actuelle sur une VM Linux du cloud.


01    Décrire avec Terraform une VM Linux,                                 Terraform
      son réseau et ses règles d’accès.

02    Automatiser au démarrage Docker Compose
                                                                         Cloud / VM Linux
      avec les deux conteneurs existants.

03    Configurer l’IP publique du relais et
                                                                        App web     Conteneur
      les liens WHIP, WHEP et du QR code.

                                                                           Docker Compose
04    Relire le plan, déployer et tester
      la lecture vidéo depuis un téléphone.


                                                                                                11
```
