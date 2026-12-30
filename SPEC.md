Cahier des charges : Coach Langues IA (Anglais & Portugais Brésilien)


1. Vision et objectif

Application web responsive (PC & mobile, prête pour GitHub Pages) conçue pour éliminer la procrastination et progresser rapidement en Anglais et en Portugais Brésilien via des sessions courtes (5 minutes), ludiques et adaptées au niveau réel de l'utilisateur.

2. Séparation stricte des deux parcours

L'utilisateur choisit dès l'accueil entre deux parcours totalement indépendants (chacun avec ses propres statistiques, son historique et son niveau CECRL estimé) :
• Parcours Anglais (en-US) : Niveau cible B1/B2. Axé sur la fluidité, les expressions naturelles et des thèmes stimulants (cybersécurité, tech, économie, actualité).
• Parcours Portugais Brésilien (pt-BR) : Niveau départ grand débutant A1. Axé sur la compréhension concrète, les structures essentielles et les faux-amis avec le français. Utilisation exclusive du portugais brésilien (pt-BR).

3. Étape 1 : Test de positionnement initial (Onboarding)

Avant la première session d'entraînement dans une langue, l'utilisateur passe un diagnostic rapide de 8 questions progressives :
• Évalue séparément la compréhension écrite (QCM en contexte) et l'expression écrite (courtes phrases à traduire ou compléter).
• À la fin du test, calcule un profil de départ (ex. : Compréhension B1 / Expression B2 en Anglais ; A1 en Portugais Brésilien) et calibre automatiquement la difficulté des exercices.
• Possibilité de refaire le test de positionnement à tout moment depuis les paramètres.

4. Étape 2 : Session Express anti-procrastination (5 minutes)

Un bouton principal "Lancer ma session (5 min)" démarre immédiatement un entraînement rythmé avec barre de progression et chronomètre :
• Mix d'exercices interactifs locaux (0 latence, hors-ligne) :
	1. Compréhension en contexte (i+1) : court extrait + question de compréhension.
	2. Remise dans l'ordre des mots d'une phrase naturelle.
	3. Phrase à trou (vocabulaire, prépositions ou conjugaison ciblée).
• Audio natif : Bouton d'écoute sur chaque phrase via window.speechSynthesis (en-US et pt-BR).
• Répétition espacée (SRS à 4 niveaux) : Après chaque item, l'utilisateur évalue la difficulté (À revoir / Difficile / Correct / Facile) pour planifier la prochaine révision. Les items ratés plus de 3 fois sont marqués comme "Points de blocage" prioritaires.

5. Étape 3 : Coach IA & Analyse des lacunes (via API OpenRouter / OpenAI-compatible)

• Configuration flexible dans l'interface : Champ pour entrer l'URL de base de l'API (par défaut https://openrouter.ai/api/v1), le nom du modèle (ex. z-ai/glm-5.3:free) et la clé API (stockée uniquement dans localStorage).
• Défis d'expression écrite corrigés par l'IA : À la fin de chaque session (ou en mode dédié), 2 mini-défis d'expression écrite sont corrigés par l'IA qui renvoie un JSON structuré :
	• Validation du sens + version naturelle corrigée (en-US ou pt-BR).
	• Explication courte et bienveillante en français de l'erreur précise.
	• Ajout automatique de la lacune détectée dans le tableau de bord de l'utilisateur.
• Génération à la demande : Bouton "Générer 5 exercices sur mes lacunes" pour créer de nouveaux exercices ciblés en local.
• Mode dégradé garanti : Si aucune clé API n'est configurée ou en cas d'erreur réseau/429, l'application fonctionne intégralement avec la base locale (js/data.js).

6. Tableau de bord & Portabilité

• Affichage clair : Niveau actuel, Série quotidienne (streak), Points forts et Top des lacunes à travailler.
• Boutons Exporter ma progression (.json) et Importer une sauvegarde (.json) pour passer facilement du PC au smartphone.