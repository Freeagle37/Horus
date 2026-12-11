# Horus — simulateurs patrimoniaux (V1)

Application web installable (PWA), sans serveur ni compte. Tout est calculé dans le navigateur.

Fichiers : index.html, styles.css, app.js (logique + graphiques), scanneur.js (onglet « Scanneur » : frais de tous les placements et fiscalité, styles inclus), chart.umd.js (Chart.js 4.4.1 embarqué pour le hors-ligne), sw.js (cache hors connexion), manifest.webmanifest, icônes.

Lancer en local : `python3 -m http.server` dans ce dossier, puis ouvrir http://localhost:8000.
Installer : il faut l'héberger en HTTPS (GitHub Pages, Netlify…), puis « Installer » sur ordinateur (Chrome/Edge) ou « Ajouter à l'écran d'accueil » sur téléphone.

Paramètres fiscaux dans fiscalite.js, tenu à jour par la veille fiscale (voir ../veille-fiscale/CONSIGNES.md). app.js garde des valeurs de secours.

## Ma situation (patrimoine.js)
Pages #patrimoine, #budget, #objectifs et #simulateurs (regroupe les simulateurs : épargne et intérêts composés, crédit, locatif, scanneur). Données sur l'appareil dans localStorage `horus:situation` (actifs, dettes, revenus, dépenses, objectifs, historique mensuel du patrimoine net), export/import JSON.
Nouveaux modules : app.js expose `window.Horus` (ROUTES, render, utilitaires graphiques) ; un module ajoute ses pages dans `Horus.ROUTES` puis appelle `Horus.render()`. Navigation : `data-routes="a b c"` sur un lien pour le marquer actif sur plusieurs pages.
Aperçu artifact tout-en-un : `python3 outils/build-artifact.py` (génère horus-app.html dans le dossier courant).

## Comptes et agent de sécurité (compte.js)
Chargé avant les autres modules. app.js, patrimoine.js, scanneur.js… sont déclarés `<script type="text/plain" data-horus-module>` dans index.html et ne démarrent qu'après la connexion (un nouveau module doit suivre la même règle).
- Un compte par utilisateur, sur l'appareil. Clé de données AES-GCM 256 aléatoire, chiffrée par le mot de passe (PBKDF2-SHA256, 600 000 itérations) et par une clé de secours de 32 caractères affichée une seule fois.
- Toutes les clés localStorage `horus:…` sont interceptées et vivent dans le coffre chiffré du compte (`horusSec:compte:<id>`). À la création du premier compte, les données en clair déjà présentes y sont rattachées puis effacées.
- Agent de sécurité : mot de passe d'au moins 12 caractères jugé « fort », blocage après 5 échecs (30 s, doublé à chaque nouvel échec, 1 h max), alerte des tentatives échouées à la connexion suivante, verrouillage après inactivité (15 min par défaut), journal, score de protection, changement de mot de passe, nouvelle clé de secours, suppression. Page #compte.
- Changer de compte : menu du bouton du compte (en haut à droite) ou bouton dans #compte ; la session est enregistrée puis l'écran de connexion s'ouvre sans compte présélectionné.
- Autre appareil : « Mon compte → Exporter mon compte » donne un fichier chiffré (format horus-compte) ; l'écran de création propose « Se connecter », qui mène à la connexion ou à l'import de ce fichier.
- Synchronisation entre appareils (Mon compte → Synchronisation) : la fiche du compte (coffre chiffré + clé de données chiffrée par le mot de passe) est envoyée sur un serveur Supabase, qui ne peut rien lire. Accès par un code de 28 caractères (QR code, lien `#lier=CODE`), propre au compte ; le serveur n'en garde qu'une empreinte. Fusion clé par clé (la modification la plus récente gagne, suppressions comprises), version optimiste côté serveur, synchro à la connexion, 4 s après une modification, au retour sur l'appli et chaque minute. Un mot de passe changé sur un appareil est récupéré à la connexion sur les autres. Configuration : `sync-config.js` (URL + clé publique anon) ; mise en place du serveur : `outils/supabase-sync.sql`. Config vide = synchro désactivée.
- Limites : le compteur d'échecs est sur l'appareil (quelqu'un qui modifie le stockage peut le remettre à zéro), la vraie barrière est le chiffrement et la force du mot de passe. Sans stockage ou hors HTTPS, l'appli tourne sans compte et n'enregistre rien.
