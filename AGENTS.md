Instructions du projet : Coach Langues IA (Anglais & Portugais Brésilien)


1. Stack technique et contraintes

• Technologies autorisées : HTML5, CSS3, JavaScript ES6+ Vanilla (modules ES <script type="module">).
• Interdictions : Aucun framework frontend (pas de React, Vue, Tailwind CDN), aucun bundler (pas de Vite/Webpack), aucun backend requis. L'application doit fonctionner directement en ouvrant index.html ou via un simple serveur statique local (python -m http.server).
• Stockage : Uniquement via localStorage encapsulé dans js/storage.js.
- **Déploiement Web & Mobilité :** L'interface doit être 100 % responsive (utilisable confortablement sur smartphone comme sur PC) et prête à être hébergée gratuitement sur GitHub Pages (chemins relatifs uniquement).
- **Portabilité des données :** Inclure un bouton « Exporter / Importer ma progression (.json) » dans les paramètres pour transférer facilement son profil, ses statistiques et ses lacunes d'un appareil à l'autre.
- **Structure finale des fichiers** (chemins relatifs uniquement) :
	- `index.html` : squelette HTML, `<script type="module" src="./js/app.js">`, aucune logique inline.
	- `css/styles.css` : feuille de style unique, mobile-first, sans CDN ni police externe.
	- `js/storage.js` : accès localStorage, schéma/migration, assainissement, export/import (jamais la clé API dans l'export).
	- `js/data.js` : banque locale (diagnostics, exercices, sujets d'écriture), configuration des parcours et marqueurs pt-PT interdits.
	- `js/session.js` : moteur pédagogique pur (scoring onboarding, file de session, SRS 4 niveaux, lacunes, streak).
	- `js/api.js` : client IA compatible OpenAI (base URL, modèle, clé), validation stricte du JSON, erreurs normalisées en français.
	- `js/app.js` : seule couche UI (routeur, rendu DOM sécurisé, TTS, chrono, replis locaux).
- **Note exécution locale :** les modules ES étant bloqués en `file://` par les navigateurs, le lancement de référence se fait via un serveur statique local (`python -m http.server`).

2. Règles linguistiques et pédagogiques strictes

• Séparation des parcours : L'application gère deux parcours totalement indépendants avec chacun son propre profil de niveau (Compréhension écrite vs Expression écrite) :
	1. Anglais (en-US) : Niveau cible B1/B2. Privilégier la fluidité, les expressions naturelles et des thèmes stimulants (cybersécurité, tech, économie, actualité, culture, politique, littérature).
	2. Portugais Brésilien (pt-BR) : Niveau départ grand débutant A1. RÈGLE ABSOLUE : Utiliser exclusivement du portugais brésilien (pt-BR, ex. "você", "ônibus", "trem", "legal", gérondif "-ndo"). Ne JAMAIS utiliser de portugais européen (pt-PT).
• Synthèse vocale : Utiliser window.speechSynthesis en forçant utterance.lang = 'en-US' pour l'anglais et utterance.lang = 'pt-BR' pour le portugais.

3. Règles de sécurité (Strictes)

• Protection XSS : Ne JAMAIS injecter de texte provenant de l'utilisateur ou d'une réponse API via .innerHTML. Toujours utiliser .textContent ou créer les éléments DOM proprement (document.createElement).
• Gestion de la clé API : Ne JAMAIS écrire de clé API en dur dans le code ou dans un fichier du dépôt. La clé API (OpenRouter ou compatible OpenAI) est saisie par l'utilisateur dans l'interface et stockée uniquement dans localStorage. Valeurs par défaut des réglages : URL de base `https://openrouter.ai/api/v1`, modèle `openrouter/free`, clé API vide.
• Gestion des erreurs API : Toujours encadrer les appels fetch dans un try/catch propre, gérer les erreurs HTTP (notamment 429 Rate Limit) avec un message clair en français, et basculer automatiquement sur les exercices hors-ligne de js/data.js si l'API est indisponible.

4. Workflow de développement

• Toujours proposer un plan concis avant de créer ou modifier plusieurs fichiers.
• Garder chaque fichier modulaire, lisible et commenté en français.