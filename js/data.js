/**
 * data.js — Banque de contenu locale de Coach Langues IA (100 % hors-ligne).
 *
 * Contient :
 * - la configuration des deux parcours strictement séparés :
 *     • Anglais (en-US), cible B1/B2, thèmes stimulants ;
 *     • Portugais brésilien (pt-BR), départ grand débutant A1, uniquement du pt-BR ;
 * - les 8 questions de diagnostic par parcours (4 compréhension + 4 expression) ;
 * - les exercices locaux (compréhension, remise en ordre, texte à trous) ;
 * - les sujets de défis d'expression écrite avec corrigé indicatif hors-ligne ;
 * - les catégories de lacunes et les marqueurs pt-PT interdits dans les sorties IA.
 *
 * Ce module n'a volontairement aucune dépendance (ni DOM, ni localStorage).
 */

/* --------------------------------------------------------------------------
   1. Configuration des parcours
   -------------------------------------------------------------------------- */

/** Ordre CECRL utilisé pour calibrer la difficulté des exercices. */
export const CEFR_ORDER = ["A1", "A2", "B1", "B2", "C1"];

export const TRACKS = {
  en: {
    id: "en",
    label: "Anglais",
    shortLabel: "EN",
    locale: "en-US",
    description:
      "Objectif B1/B2 : gagner en fluidité avec des expressions naturelles et des thèmes stimulants (cybersécurité, tech, économie, actualité, culture, politique, littérature).",
    startCefr: "A2",
    targetCefr: "B2",
    themes: ["cybersécurité", "technologie", "économie", "actualité", "culture", "politique", "littérature", "voyage", "vie quotidienne"],
    // Pourcentage de bonnes réponses (0 à 100) → niveau CECRL estimé.
    levelScale: [
      { minPercent: 0, cefr: "A1" },
      { minPercent: 25, cefr: "A2" },
      { minPercent: 50, cefr: "B1" },
      { minPercent: 75, cefr: "B2" }
    ]
  },
  pt: {
    id: "pt",
    label: "Portugais brésilien",
    shortLabel: "PT-BR",
    locale: "pt-BR",
    description:
      "Départ grand débutant A1 : compréhension concrète, structures essentielles et faux-amis avec le français. Exclusivement du portugais brésilien (pt-BR).",
    startCefr: "A1",
    targetCefr: "A2",
    themes: ["vie quotidienne", "famille", "alimentation", "transports", "travail", "loisirs", "faux-amis"],
    // Le parcours démarre à A1 : seuls les scores élevés font passer en A2.
    levelScale: [
      { minPercent: 0, cefr: "A1" },
      { minPercent: 75, cefr: "A2" }
    ]
  }
};

/* --------------------------------------------------------------------------
   2. Catégories de lacunes et consignes génériques
   -------------------------------------------------------------------------- */

export const GAP_CATEGORIES = [
  { id: "grammaire", label: "Grammaire" },
  { id: "conjugaison", label: "Conjugaison" },
  { id: "vocabulaire", label: "Vocabulaire" },
  { id: "prepositions", label: "Prépositions" },
  { id: "syntaxe", label: "Syntaxe / ordre des mots" },
  { id: "orthographe", label: "Orthographe" },
  { id: "comprehension", label: "Compréhension écrite" },
  { id: "expression", label: "Expression écrite" },
  { id: "faux-amis", label: "Faux-amis" },
  { id: "autre", label: "Autre" }
];

export const EXERCISE_INSTRUCTIONS = {
  reading: "Lis le texte et choisis la bonne réponse.",
  order: "Remets les mots dans l’ordre pour former une phrase naturelle.",
  cloze: "Complète la phrase avec le mot qui convient.",
  free: "Rédige ta réponse en quelques phrases dans la langue cible."
};

/* --------------------------------------------------------------------------
   3. Garde-fou linguistique pt-BR (utilisé pour contrôler les sorties IA)
   -------------------------------------------------------------------------- */

/**
 * Marqueurs du portugais européen (pt-PT) à refuser dans les textes portugais
 * produits par l'IA. À n'appliquer qu'aux champs rédigés en portugais
 * (jamais aux explications en français).
 */
export const PT_BR_FORBIDDEN_WORDS = [
  "autocarro",
  "autocarros",
  "comboio",
  "comboios",
  "telemóvel",
  "telemóveis",
  "pequeno-almoço",
  "pequeno almoço",
  "sumo",
  "sumos",
  "gelado",
  "gelados",
  "casa de banho",
  "quarto de banho",
  "frigorífico",
  "frigoríficos",
  "rapariga",
  "raparigas",
  "ementa",
  "ementas",
  "montra",
  "bicha",
  "fixe",
  "acção",
  "acções",
  "actual",
  "actuais",
  "directo",
  "directos",
  "objectivo",
  "objectivos",
  "óptimo",
  "óptima",
  "facto",
  "contacto",
  "contactos",
  "receção",
  "perspetiva"
];

/**
 * Tournures pt-PT caractéristiques :
 * - « estar a + infinitif » au lieu du gérondif brésilien (« estar + -ndo ») ;
 * - conjugaisons de la 2e personne du singulier (« tu »), à éviter puisqu'on
 *   enseigne « você » en pt-BR.
 */
export const PT_BR_FORBIDDEN_PATTERNS = [
  /(?<![\p{L}])(estou|está|estamos|estão|estava|estavam)\s+a\s+\p{L}+(?:r|r-se)(?![\p{L}])/iu,
  /(?<![\p{L}])(estás|tens|fazes|dizes|podes|queres|sabes|vais|andas|falas|moras|gostas)(?![\p{L}])/iu
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Détecte les marqueurs pt-PT dans un texte portugais.
 * Retourne un tableau de marqueurs trouvés (vide si le texte est conforme).
 */
export function findPtPtMarkers(text) {
  if (typeof text !== "string" || text.trim() === "") return [];
  const found = new Set();

  for (const pattern of PT_BR_FORBIDDEN_PATTERNS) {
    const match = text.match(pattern);
    if (match) found.add(match[0]);
  }

  for (const word of PT_BR_FORBIDDEN_WORDS) {
    const regex = new RegExp(`(?<![\\p{L}])${escapeRegExp(word)}(?![\\p{L}])`, "iu");
    const match = text.match(regex);
    if (match) found.add(match[0]);
  }

  return [...found];
}

/* --------------------------------------------------------------------------
   4. Diagnostics d'onboarding (8 questions progressives par parcours)
   -------------------------------------------------------------------------- */

export const ONBOARDING = {
  en: [
    {
      id: "en-diag-01",
      lang: "en",
      dimension: "reading",
      step: 1,
      cefr: "A2",
      format: "mcq",
      instruction: "Lis le passage et choisis la bonne réponse.",
      text: "Emma works in a small bookshop in London. She opens the shop at nine o’clock and usually reads a book during her lunch break.",
      question: "What does Emma usually do at lunchtime?",
      options: [
        "She reads a book",
        "She opens the shop",
        "She buys books in London",
        "She works in a café"
      ],
      correctIndex: 0,
      explanation: "« Usually » = habituellement, marqueur du présent simple. Le texte dit qu’elle lit un livre pendant sa pause déjeuner.",
      audioText: "Emma works in a small bookshop in London. She opens the shop at nine o’clock and usually reads a book during her lunch break."
    },
    {
      id: "en-diag-02",
      lang: "en",
      dimension: "writing",
      step: 2,
      cefr: "A2",
      format: "cloze",
      instruction: "Complète la phrase avec la forme correcte du verbe entre parenthèses.",
      prompt: "She ___ (go) to work by bus every day.",
      answers: ["goes"],
      explanation: "Présent simple, 3e personne du singulier : go → goes. « Every day » indique une habitude."
    },
    {
      id: "en-diag-03",
      lang: "en",
      dimension: "reading",
      step: 3,
      cefr: "B1",
      format: "mcq",
      instruction: "Lis le passage et choisis la bonne réponse.",
      text: "Last weekend, Tom planned to go hiking, but it rained all Saturday. Instead, he stayed at home, cooked a curry and watched two old films.",
      question: "Why didn’t Tom go hiking?",
      options: [
        "Because he had to work",
        "Because he was too tired",
        "Because it rained all day",
        "Because he preferred to cook"
      ],
      correctIndex: 2,
      explanation: "« But it rained all Saturday » donne la cause : il a plu tout le samedi. « Instead » = à la place, il est resté chez lui.",
      audioText: "Last weekend, Tom planned to go hiking, but it rained all Saturday. Instead, he stayed at home, cooked a curry and watched two old films."
    },
    {
      id: "en-diag-04",
      lang: "en",
      dimension: "writing",
      step: 4,
      cefr: "B1",
      format: "translate",
      instruction: "Traduis cette phrase en anglais.",
      prompt: "Je vais au travail en bus tous les jours.",
      answers: [
        "I go to work by bus every day.",
        "I go to work by bus every day",
        "Every day I go to work by bus.",
        "Every day I go to work by bus",
        "I take the bus to work every day.",
        "I take the bus to work every day"
      ],
      explanation: "Présent simple pour une habitude : « I go ». « En bus » se dit « by bus » ou « take the bus »."
    },
    {
      id: "en-diag-05",
      lang: "en",
      dimension: "reading",
      step: 5,
      cefr: "B1",
      format: "mcq",
      instruction: "Lis le passage et choisis la bonne réponse.",
      text: "Although the new library opened only a month ago, it has already become a popular meeting point for local teenagers. The staff say the quiet reading room fills up quickly after school.",
      question: "What is true about the library?",
      options: [
        "It has been open for several years",
        "It has been open for a short time and attracts young people",
        "Teenagers only go there to chat loudly",
        "The reading room is always empty after school"
      ],
      correctIndex: 1,
      explanation: "« Only a month ago » = il y a seulement un mois. « Fills up quickly » = se remplit vite. « Although » introduit une opposition.",
      audioText: "Although the new library opened only a month ago, it has already become a popular meeting point for local teenagers. The staff say the quiet reading room fills up quickly after school."
    },
    {
      id: "en-diag-06",
      lang: "en",
      dimension: "writing",
      step: 6,
      cefr: "B1",
      format: "translate",
      instruction: "Traduis cette phrase en anglais.",
      prompt: "Si j’avais plus de temps, je lirais davantage.",
      answers: [
        "If I had more time, I would read more.",
        "If I had more time, I would read more",
        "If I had more time, I’d read more.",
        "If I had more time, I’d read more",
        "If I had more time I would read more.",
        "If I had more time I would read more"
      ],
      explanation: "Conditionnel type 2 : « If + past simple » (had), puis « would + base verbale » (would read). « Davantage » = more."
    },
    {
      id: "en-diag-07",
      lang: "en",
      dimension: "reading",
      step: 7,
      cefr: "B2",
      format: "mcq",
      instruction: "Lis le passage et choisis la bonne réponse.",
      text: "Critics often assume that a novel’s popularity reflects its quality. Yet history shows the opposite: some masterpieces were ignored for decades, while mediocre bestsellers vanished from bookshops within a year.",
      question: "What is the writer’s main point?",
      options: [
        "Popularity is not always a reliable sign of literary quality",
        "Critics always recognise masterpieces immediately",
        "Best-sellers never disappear from bookshops",
        "Novels are more popular than poetry"
      ],
      correctIndex: 0,
      explanation: "« Yet » = pourtant, « the opposite » = le contraire. Le passage oppose succès commercial et qualité littéraire (« mediocre bestsellers »).",
      audioText: "Critics often assume that a novel’s popularity reflects its quality. Yet history shows the opposite: some masterpieces were ignored for decades, while mediocre bestsellers vanished from bookshops within a year."
    },
    {
      id: "en-diag-08",
      lang: "en",
      dimension: "writing",
      step: 8,
      cefr: "B2",
      format: "translate",
      instruction: "Traduis cette phrase en anglais.",
      prompt: "La loi a non seulement réduit la pollution, mais elle a aussi amélioré la santé publique.",
      answers: [
        "The law not only reduced pollution, but it also improved public health.",
        "The law not only reduced pollution, but it also improved public health",
        "The law not only reduced pollution but also improved public health.",
        "The law not only reduced pollution but also improved public health",
        "The law not only reduced pollution, but also improved public health.",
        "The law not only reduced pollution, but also improved public health",
        "Not only did the law reduce pollution, but it also improved public health.",
        "Not only did the law reduce pollution, but it also improved public health"
      ],
      explanation: "Structure « not only … but also … ». Une inversion est aussi possible en tête de phrase : « Not only did the law reduce… »."
    }
  ],

  pt: [
    {
      id: "pt-diag-01",
      lang: "pt",
      dimension: "reading",
      step: 1,
      cefr: "A1",
      format: "mcq",
      instruction: "Leia o texto e escolha a resposta certa.",
      text: "Oi! Eu sou a Beatriz. Eu moro em Salvador e trabalho numa loja de roupas.",
      question: "Onde Beatriz mora?",
      options: [
        "Em uma loja de roupas",
        "Em Salvador",
        "No Rio de Janeiro",
        "Em uma escola"
      ],
      correctIndex: 1,
      explanation: "« Eu moro em Salvador » = j’habite à Salvador. « Numa loja » = dans un magasin (loja + em + uma).",
      audioText: "Oi! Eu sou a Beatriz. Eu moro em Salvador e trabalho numa loja de roupas."
    },
    {
      id: "pt-diag-02",
      lang: "pt",
      dimension: "writing",
      step: 2,
      cefr: "A1",
      format: "cloze",
      instruction: "Complète avec le verbe « ser » au présent (eu).",
      prompt: "Eu ___ estudante de português.",
      answers: ["sou"],
      explanation: "Verbe « ser » au présent : eu sou. Il exprime ici l’identité : « je suis étudiant(e) »."
    },
    {
      id: "pt-diag-03",
      lang: "pt",
      dimension: "reading",
      step: 3,
      cefr: "A1",
      format: "mcq",
      instruction: "Leia o texto e escolha a resposta certa.",
      text: "Todos os dias, Lucas acorda às seis da manhã. Ele toma café, pega o ônibus e chega ao trabalho às oito.",
      question: "Como Lucas vai para o trabalho?",
      options: [
        "De carro",
        "A pé",
        "De ônibus",
        "De trem"
      ],
      correctIndex: 2,
      explanation: "« Pega o ônibus » = il prend le bus (pt-BR : « ônibus », jamais « autocarro »). « Todos os dias » = tous les jours.",
      audioText: "Todos os dias, Lucas acorda às seis da manhã. Ele toma café, pega o ônibus e chega ao trabalho às oito."
    },
    {
      id: "pt-diag-04",
      lang: "pt",
      dimension: "writing",
      step: 4,
      cefr: "A1",
      format: "translate",
      instruction: "Traduis cette phrase en portugais.",
      prompt: "J’aime le café.",
      answers: [
        "Eu gosto de café.",
        "Eu gosto de café",
        "Gosto de café.",
        "Gosto de café"
      ],
      explanation: "« Gostar de » = aimer. Le sujet « eu » peut être omis : « Gosto de café » est très naturel."
    },
    {
      id: "pt-diag-05",
      lang: "pt",
      dimension: "reading",
      step: 5,
      cefr: "A1",
      format: "mcq",
      instruction: "Leia o texto e escolha a resposta certa.",
      text: "Ana gosta de frutas, mas não gosta de banana. No café da manhã, ela come manga e bebe suco de laranja.",
      question: "O que Ana não gosta de comer?",
      options: [
        "Manga",
        "Banana",
        "Laranja",
        "Pão"
      ],
      correctIndex: 1,
      explanation: "« Não gosta de banana » = elle n’aime pas la banane. « Café da manhã » (pt-BR) = petit-déjeuner ; « suco » = jus.",
      audioText: "Ana gosta de frutas, mas não gosta de banana. No café da manhã, ela come manga e bebe suco de laranja."
    },
    {
      id: "pt-diag-06",
      lang: "pt",
      dimension: "writing",
      step: 6,
      cefr: "A1",
      format: "cloze",
      instruction: "Complète avec le verbe « estar » au présent (nós).",
      prompt: "Nós ___ morando no Brasil.",
      answers: ["estamos"],
      explanation: "« Estar » au présent : nós estamos. Suivi du gérondif « morando » (-ndo), typique du pt-BR : nous sommes en train d’habiter."
    },
    {
      id: "pt-diag-07",
      lang: "pt",
      dimension: "reading",
      step: 7,
      cefr: "A1",
      format: "mcq",
      instruction: "Leia o texto e escolha a resposta certa.",
      text: "Amanhã é sábado e eu vou à praia com meus amigos. Nós vamos nadar de manhã e almoçar num restaurante perto do mar.",
      question: "O que eles vão fazer de manhã?",
      options: [
        "Vão almoçar",
        "Vão trabalhar",
        "Vão nadar",
        "Vão estudar"
      ],
      correctIndex: 2,
      explanation: "« Nós vamos nadar » = nous allons nager. « Ir + infinitif » exprime le futur proche. « Perto do mar » = près de la mer.",
      audioText: "Amanhã é sábado e eu vou à praia com meus amigos. Nós vamos nadar de manhã e almoçar num restaurante perto do mar."
    },
    {
      id: "pt-diag-08",
      lang: "pt",
      dimension: "writing",
      step: 8,
      cefr: "A2",
      format: "translate",
      instruction: "Traduis cette phrase en portugais.",
      prompt: "Nous sommes en train d’apprendre le portugais.",
      answers: [
        "Nós estamos aprendendo português.",
        "Nós estamos aprendendo português",
        "Estamos aprendendo português.",
        "Estamos aprendendo português",
        "A gente está aprendendo português.",
        "A gente está aprendendo português"
      ],
      explanation: "« Estar + gérondif en -ndo » (estamos aprendendo) exprime l’action en cours, très courant en pt-BR. « A gente » (3e personne du singulier) est aussi très utilisé au Brésil."
    }
  ]
};

/* --------------------------------------------------------------------------
   5. Banque d'exercices locaux — ANGLAIS (en-US, B1/B2)
   -------------------------------------------------------------------------- */

export const BANK = {
  en: [
    /* ---------- Compréhension écrite (B1/B2) ---------- */
    {
      id: "en-read-01",
      lang: "en",
      type: "reading",
      cefr: "B1",
      theme: "cybersécurité",
      gapCategory: "comprehension",
      text: "A phishing email often looks harmless at first glance. It may copy the logo of a bank you trust and urge you to “confirm your details” before midnight. The safest reflex is simple: never click the link. Open your banking app directly instead.",
      question: "What should you do if you receive this kind of email?",
      options: [
        "Click the link quickly before midnight",
        "Reply to ask whether the message is real",
        "Open your banking app directly without clicking",
        "Forward the message to your friends"
      ],
      correctIndex: 2,
      explanation: "« Urge you to » signifie « vous presser de ». Face à un e-mail qui réclame vos identifiants, on ne clique jamais sur le lien : on ouvre directement l’application officielle.",
      audioText: "A phishing email often looks harmless at first glance. It may copy the logo of a bank you trust and urge you to “confirm your details” before midnight. The safest reflex is simple: never click the link. Open your banking app directly instead."
    },
    {
      id: "en-read-02",
      lang: "en",
      type: "reading",
      cefr: "B1",
      theme: "technologie",
      gapCategory: "comprehension",
      text: "When my grandmother got her first smartphone, she was convinced it was spying on her. In fact, she had simply accepted every permission request without reading it. Her grandson spent an hour turning off microphone and location access for apps she never used.",
      question: "Why did the phone seem to be spying on her?",
      options: [
        "Because her grandson had installed a hidden app",
        "Because she had accepted many permissions without checking",
        "Because the phone was brand new",
        "Because she never turned it on"
      ],
      correctIndex: 1,
      explanation: "« Permission request » = demande d’autorisation. Le téléphone ne l’espionnait pas : elle avait accepté toutes les autorisations sans les lire, y compris l’accès au micro et à la localisation.",
      audioText: "When my grandmother got her first smartphone, she was convinced it was spying on her. In fact, she had simply accepted every permission request without reading it. Her grandson spent an hour turning off microphone and location access for apps she never used."
    },
    {
      id: "en-read-03",
      lang: "en",
      type: "reading",
      cefr: "B1",
      theme: "économie",
      gapCategory: "comprehension",
      text: "Since the bakery on the corner raised its prices, my neighbour has started baking her own bread. “At first it was about saving money,” she admits, “but now I actually prefer the taste.”",
      question: "What is true about the neighbour?",
      options: [
        "She started baking to save money and now enjoys it",
        "She stopped eating bread because it is too expensive",
        "She opened a new bakery on the corner",
        "She still buys all her bread from the bakery"
      ],
      correctIndex: 0,
      explanation: "« Saving money » = économiser de l’argent. Elle a commencé par souci d’économie, mais elle apprécie désormais le goût de son pain fait maison.",
      audioText: "Since the bakery on the corner raised its prices, my neighbour has started baking her own bread. “At first it was about saving money,” she admits, “but now I actually prefer the taste.”"
    },
    {
      id: "en-read-04",
      lang: "en",
      type: "reading",
      cefr: "B1",
      theme: "culture",
      gapCategory: "comprehension",
      text: "The festival was supposed to start at eight, but the band arrived late because their van had broken down on the motorway. Nobody really minded: people simply shared snacks and talked to strangers until the music finally began.",
      question: "How did the audience react to the delay?",
      options: [
        "They complained loudly and asked for refunds",
        "They left the festival before the band arrived",
        "They stayed friendly and socialised while waiting",
        "They helped repair the band’s van"
      ],
      correctIndex: 2,
      explanation: "« Nobody really minded » = personne ne s’en est vraiment formalisé. Le public a partagé des snacks et discuté en attendant la musique.",
      audioText: "The festival was supposed to start at eight, but the band arrived late because their van had broken down on the motorway. Nobody really minded: people simply shared snacks and talked to strangers until the music finally began."
    },
    {
      id: "en-read-05",
      lang: "en",
      type: "reading",
      cefr: "B1",
      theme: "actualité",
      gapCategory: "comprehension",
      text: "City officials have announced that the old railway station will be turned into a community centre. Local residents welcomed the plan, although some warned that the renovation could take longer than promised.",
      question: "What do some residents fear?",
      options: [
        "That the station will be demolished",
        "That the work could take longer than announced",
        "That the community centre will be too expensive to use",
        "That the railway will stop running"
      ],
      correctIndex: 1,
      explanation: "« Although some warned » introduit une réserve : certains craignent que la rénovation dure plus longtemps que promis. « Turned into » = transformée en.",
      audioText: "City officials have announced that the old railway station will be turned into a community centre. Local residents welcomed the plan, although some warned that the renovation could take longer than promised."
    },
    {
      id: "en-read-06",
      lang: "en",
      type: "reading",
      cefr: "B1",
      theme: "littérature",
      gapCategory: "comprehension",
      text: "The detective had read the letter three times, yet he still could not decide whether the writer was asking for help or simply trying to waste his time. In the end, he put on his coat and went out into the rain.",
      question: "What can we infer about the detective?",
      options: [
        "He understood the letter immediately",
        "He was sure the writer needed help",
        "He remained uncertain but decided to act",
        "He threw the letter away and stayed home"
      ],
      correctIndex: 2,
      explanation: "« Yet » = pourtant, « in the end » = finalement. Il hésite encore sur l’intention de l’auteur, mais il décide malgré tout de sortir.",
      audioText: "The detective had read the letter three times, yet he still could not decide whether the writer was asking for help or simply trying to waste his time. In the end, he put on his coat and went out into the rain."
    },
    {
      id: "en-read-07",
      lang: "en",
      type: "reading",
      cefr: "B2",
      theme: "cybersécurité",
      gapCategory: "comprehension",
      text: "As companies migrate their services to the cloud, the boundary between “inside” and “outside” the network has become increasingly blurred. Attackers rarely break in through a dramatic exploit; more often, they log in with stolen credentials that were reused across several websites. Experts therefore insist that multi-factor authentication is no longer a nice-to-have but a baseline requirement.",
      question: "According to the experts, multi-factor authentication is…",
      options: [
        "an optional extra reserved for large companies",
        "a basic security requirement",
        "a replacement for strong passwords",
        "useful only against dramatic attacks"
      ],
      correctIndex: 1,
      explanation: "« A nice-to-have » = un luxe facultatif, opposé à « a baseline requirement » = une exigence de base. « Blurred » = floue ; « stolen credentials » = identifiants volés.",
      audioText: "As companies migrate their services to the cloud, the boundary between “inside” and “outside” the network has become increasingly blurred. Attackers rarely break in through a dramatic exploit; more often, they log in with stolen credentials that were reused across several websites. Experts therefore insist that multi-factor authentication is no longer a nice-to-have but a baseline requirement."
    },
    {
      id: "en-read-08",
      lang: "en",
      type: "reading",
      cefr: "B2",
      theme: "technologie",
      gapCategory: "comprehension",
      text: "The startup’s new translation tool was praised for its speed, but reviewers noted that it occasionally “hallucinated” names and dates with complete confidence. Users who checked every output carefully were satisfied; those who trusted it blindly sometimes published embarrassing mistakes.",
      question: "What weakness do the reviewers point out?",
      options: [
        "The tool is too slow for long documents",
        "The tool invents details while sounding completely sure",
        "The tool refuses to translate proper names",
        "The tool only works for a few languages"
      ],
      correctIndex: 1,
      explanation: "« To hallucinate » = inventer des informations. L’outil produit parfois des noms ou des dates erronés avec une assurance totale ; « blindly » = aveuglément.",
      audioText: "The startup’s new translation tool was praised for its speed, but reviewers noted that it occasionally “hallucinated” names and dates with complete confidence. Users who checked every output carefully were satisfied; those who trusted it blindly sometimes published embarrassing mistakes."
    },
    {
      id: "en-read-09",
      lang: "en",
      type: "reading",
      cefr: "B2",
      theme: "économie",
      gapCategory: "comprehension",
      text: "Central banks face a delicate balancing act: raising interest rates can tame inflation, but it also makes borrowing more expensive, which may slow down investment and hiring. Policymakers must therefore decide how much pain the economy can absorb without slipping into recession.",
      question: "What dilemma do central banks face?",
      options: [
        "How to fight inflation without pushing the economy into recession",
        "Whether to lower interest rates to encourage inflation",
        "How to make borrowing cheaper for large companies",
        "Whether to abolish interest rates completely"
      ],
      correctIndex: 0,
      explanation: "« A balancing act » = un exercice d’équilibre. « Tame inflation » = maîtriser l’inflation ; « slip into recession » = basculer en récession.",
      audioText: "Central banks face a delicate balancing act: raising interest rates can tame inflation, but it also makes borrowing more expensive, which may slow down investment and hiring. Policymakers must therefore decide how much pain the economy can absorb without slipping into recession."
    },
    {
      id: "en-read-10",
      lang: "en",
      type: "reading",
      cefr: "B2",
      theme: "politique",
      gapCategory: "comprehension",
      text: "The mayor’s proposal to pedestrianise the city centre divided residents. Shop owners feared a drop in customers, while parents and cyclists argued that cleaner air and safer streets would benefit everyone. After weeks of heated debate, the council agreed to a six-month trial.",
      question: "What was the outcome of the debate?",
      options: [
        "The council rejected the proposal outright",
        "The city centre was permanently closed to cars",
        "The council agreed to test the measure for six months",
        "Shop owners were given compensation"
      ],
      correctIndex: 2,
      explanation: "« Heated debate » = débat houleux. Le conseil a opté pour un compromis : une période d’essai de six mois, « a trial ».",
      audioText: "The mayor’s proposal to pedestrianise the city centre divided residents. Shop owners feared a drop in customers, while parents and cyclists argued that cleaner air and safer streets would benefit everyone. After weeks of heated debate, the council agreed to a six-month trial."
    },
    {
      id: "en-read-11",
      lang: "en",
      type: "reading",
      cefr: "B2",
      theme: "culture",
      gapCategory: "comprehension",
      text: "Although the novel received glowing reviews, it sold poorly at first. Only after a popular book club picked it up did word of mouth turn it into a bestseller, proving that critical praise and commercial success do not always go hand in hand.",
      question: "What does the passage suggest?",
      options: [
        "Good reviews always guarantee strong sales",
        "Critical praise and commercial success can be independent",
        "Book clubs are more influential than critics",
        "The novel was never successful commercially"
      ],
      correctIndex: 1,
      explanation: "« Glowing reviews » = critiques dithyrambiques ; « word of mouth » = bouche-à-oreille. Le succès est venu du bouche-à-oreille, pas des critiques : les deux ne vont pas forcément de pair (« go hand in hand »).",
      audioText: "Although the novel received glowing reviews, it sold poorly at first. Only after a popular book club picked it up did word of mouth turn it into a bestseller, proving that critical praise and commercial success do not always go hand in hand."
    },
    {
      id: "en-read-12",
      lang: "en",
      type: "reading",
      cefr: "B2",
      theme: "littérature",
      gapCategory: "comprehension",
      text: "The author’s prose is deliberately spare: short sentences, few adjectives, and long silences between the lines. Yet this restraint is precisely what gives the final chapter its quiet power, leaving readers to imagine the grief that the narrator never names.",
      question: "Why does the author use such a sparing style?",
      options: [
        "To make the story easier for beginners to read",
        "To show off a wide range of vocabulary",
        "To let readers infer emotions that are not stated directly",
        "Because the final chapter was left unfinished"
      ],
      correctIndex: 2,
      explanation: "« Spare » = dépouillé ; « restraint » = retenue. Le style laisse le lecteur imaginer le chagrin que le narrateur ne nomme jamais.",
      audioText: "The author’s prose is deliberately spare: short sentences, few adjectives, and long silences between the lines. Yet this restraint is precisely what gives the final chapter its quiet power, leaving readers to imagine the grief that the narrator never names."
    },

    /* ---------- Remise dans l'ordre (B1/B2) ---------- */
    {
      id: "en-order-01",
      lang: "en",
      type: "order",
      cefr: "B1",
      theme: "cybersécurité",
      gapCategory: "syntaxe",
      tokens: ["You", "should", "always", "check", "the", "sender’s", "address", "before", "opening", "an", "attachment."],
      audioText: "You should always check the sender’s address before opening an attachment.",
      explanation: "« Should » + base verbale ; « before » + gérondif (opening). « Sender’s address » = adresse de l’expéditeur."
    },
    {
      id: "en-order-02",
      lang: "en",
      type: "order",
      cefr: "B1",
      theme: "technologie",
      gapCategory: "conjugaison",
      tokens: ["My", "phone", "automatically", "updates", "its", "apps", "while", "I", "am", "sleeping."],
      audioText: "My phone automatically updates its apps while I am sleeping.",
      explanation: "Présent simple pour une habitude (« updates ») et présent continu après « while » (« I am sleeping ») pour une action en cours."
    },
    {
      id: "en-order-03",
      lang: "en",
      type: "order",
      cefr: "B1",
      theme: "économie",
      gapCategory: "conjugaison",
      tokens: ["Since", "the", "prices", "went", "up,", "we", "have", "been", "cooking", "at", "home", "more", "often."],
      audioText: "Since the prices went up, we have been cooking at home more often.",
      explanation: "« Since » + passé simple introduit une cause ; « have been cooking » (present perfect continuous) insiste sur la durée continue jusqu’à présent."
    },
    {
      id: "en-order-04",
      lang: "en",
      type: "order",
      cefr: "B1",
      theme: "culture",
      gapCategory: "conjugaison",
      tokens: ["The", "concert", "was", "cancelled", "because", "the", "singer", "had", "lost", "her", "voice."],
      audioText: "The concert was cancelled because the singer had lost her voice.",
      explanation: "Past perfect « had lost » pour une action antérieure à l’annulation. « Voice » = voix."
    },
    {
      id: "en-order-05",
      lang: "en",
      type: "order",
      cefr: "B1",
      theme: "actualité",
      gapCategory: "grammaire",
      tokens: ["If", "the", "city", "builds", "more", "bike", "lanes,", "fewer", "people", "will", "drive", "to", "work."],
      audioText: "If the city builds more bike lanes, fewer people will drive to work.",
      explanation: "Conditionnel type 1 : « if » + présent simple (« builds »), puis « will » + base verbale. « Fewer » = moins (dénombrable)."
    },
    {
      id: "en-order-06",
      lang: "en",
      type: "order",
      cefr: "B1",
      theme: "littérature",
      gapCategory: "syntaxe",
      tokens: ["She", "opened", "the", "letter", "slowly,", "afraid", "of", "what", "it", "might", "say."],
      audioText: "She opened the letter slowly, afraid of what it might say.",
      explanation: "« Might say » = pourrait dire (hypothèse). « Afraid of what… » est une proposition réduite : elle avait peur de ce que la lettre pourrait dire."
    },
    {
      id: "en-order-07",
      lang: "en",
      type: "order",
      cefr: "B2",
      theme: "cybersécurité",
      gapCategory: "grammaire",
      tokens: ["Had", "the", "company", "installed", "the", "update", "earlier,", "the", "breach", "would", "probably", "have", "been", "prevented."],
      audioText: "Had the company installed the update earlier, the breach would probably have been prevented.",
      explanation: "Conditionnel passé inversé : « Had + sujet + participe passé » remplace « If the company had installed… ». « Breach » = fuite ou faille ; « prevented » = évitée."
    },
    {
      id: "en-order-08",
      lang: "en",
      type: "order",
      cefr: "B2",
      theme: "technologie",
      gapCategory: "conjugaison",
      tokens: ["By", "the", "time", "the", "app", "finally", "launched,", "users", "had", "already", "found", "a", "competitor", "they", "preferred."],
      audioText: "By the time the app finally launched, users had already found a competitor they preferred.",
      explanation: "« By the time » + passé simple, puis past perfect (« had already found ») pour une action antérieure. « Launch » = lancer."
    },
    {
      id: "en-order-09",
      lang: "en",
      type: "order",
      cefr: "B2",
      theme: "économie",
      gapCategory: "syntaxe",
      tokens: ["The", "more", "consumers", "compare", "prices", "online,", "the", "less", "loyal", "they", "tend", "to", "be", "to", "a", "single", "brand."],
      audioText: "The more consumers compare prices online, the less loyal they tend to be to a single brand.",
      explanation: "Structure « the more…, the less… » = plus…, moins…. « Loyal to » = fidèle à ; « tend to be » = ont tendance à être."
    },
    {
      id: "en-order-10",
      lang: "en",
      type: "order",
      cefr: "B2",
      theme: "politique",
      gapCategory: "syntaxe",
      tokens: ["Not", "only", "did", "the", "new", "policy", "reduce", "traffic,", "but", "it", "also", "improved", "air", "quality."],
      audioText: "Not only did the new policy reduce traffic, but it also improved air quality.",
      explanation: "Inversion après « not only » en tête de phrase : « did the new policy reduce ». Corrélation « not only… but also… » = non seulement… mais aussi…."
    },
    {
      id: "en-order-11",
      lang: "en",
      type: "order",
      cefr: "B2",
      theme: "littérature",
      gapCategory: "grammaire",
      tokens: ["Rarely", "have", "I", "read", "a", "novel", "that", "captures", "loneliness", "so", "vividly", "and", "with", "such", "restraint."],
      audioText: "Rarely have I read a novel that captures loneliness so vividly and with such restraint.",
      explanation: "Inversion après « rarely » : « have I read ». « Capture » = saisir, rendre ; « vividly » = avec vivacité ; « restraint » = retenue."
    },
    {
      id: "en-order-12",
      lang: "en",
      type: "order",
      cefr: "B2",
      theme: "actualité",
      gapCategory: "syntaxe",
      tokens: ["The", "report,", "which", "was", "published", "on", "Monday,", "warns", "that", "remote", "work", "could", "weaken", "team", "spirit", "unless", "managers", "stay", "in", "touch."],
      audioText: "The report, which was published on Monday, warns that remote work could weaken team spirit unless managers stay in touch.",
      explanation: "Proposition relative « which was published » entre virgules ; « unless » = à moins que ; « stay in touch » = garder le contact ; « weaken » = affaiblir."
    },

    /* ---------- Textes à trous (B1/B2) ---------- */
    {
      id: "en-cloze-01",
      lang: "en",
      type: "cloze",
      cefr: "B1",
      theme: "cybersécurité",
      gapCategory: "prepositions",
      sentence: "Never share your password ___ anyone, even if the message looks official.",
      answers: ["with"],
      audioText: "Never share your password with anyone, even if the message looks official.",
      explanation: "Share something WITH someone : partager quelque chose avec quelqu’un."
    },
    {
      id: "en-cloze-02",
      lang: "en",
      type: "cloze",
      cefr: "B1",
      theme: "technologie",
      gapCategory: "grammaire",
      sentence: "This app is ___ to protect your personal data.",
      answers: ["designed"],
      audioText: "This app is designed to protect your personal data.",
      explanation: "« Be designed to + infinitif » = être conçu pour. « Personal data » = données personnelles."
    },
    {
      id: "en-cloze-03",
      lang: "en",
      type: "cloze",
      cefr: "B1",
      theme: "économie",
      gapCategory: "vocabulaire",
      sentence: "Prices have gone ___ again, so eating out is becoming expensive.",
      answers: ["up"],
      audioText: "Prices have gone up again, so eating out is becoming expensive.",
      explanation: "« Go up » = augmenter. « Eating out » = manger à l’extérieur, au restaurant."
    },
    {
      id: "en-cloze-04",
      lang: "en",
      type: "cloze",
      cefr: "B1",
      theme: "culture",
      gapCategory: "grammaire",
      sentence: "The museum is worth ___ if you are interested in modern art.",
      answers: ["visiting"],
      audioText: "The museum is worth visiting if you are interested in modern art.",
      explanation: "« Be worth + gérondif » = valoir la peine de. On dit « worth visiting » et non « worth to visit »."
    },
    {
      id: "en-cloze-05",
      lang: "en",
      type: "cloze",
      cefr: "B1",
      theme: "actualité",
      gapCategory: "vocabulaire",
      sentence: "Hundreds of volunteers turned ___ to help clean the beach after the storm.",
      answers: ["up"],
      audioText: "Hundreds of volunteers turned up to help clean the beach after the storm.",
      explanation: "« Turn up » = se présenter, arriver. À ne pas confondre avec « turn on » (allumer) ou « turn off » (éteindre)."
    },
    {
      id: "en-cloze-06",
      lang: "en",
      type: "cloze",
      cefr: "B1",
      theme: "littérature",
      gapCategory: "vocabulaire",
      sentence: "She spoke so quietly that I could ___ hear her.",
      answers: ["hardly", "barely"],
      audioText: "She spoke so quietly that I could hardly hear her.",
      explanation: "« Hardly » ou « barely » = à peine. « So… that » exprime la conséquence."
    },
    {
      id: "en-cloze-07",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "cybersécurité",
      gapCategory: "vocabulaire",
      sentence: "The hackers managed to ___ the system by exploiting a weakness in an outdated plugin.",
      answers: ["breach", "compromise"],
      audioText: "The hackers managed to breach the system by exploiting a weakness in an outdated plugin.",
      explanation: "« Breach » ou « compromise » = compromettre. « Exploit a weakness » = exploiter une faille ; « outdated » = obsolète."
    },
    {
      id: "en-cloze-08",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "économie",
      gapCategory: "vocabulaire",
      sentence: "The company decided to ___ out of the hardware market to focus on software.",
      answers: ["pull"],
      audioText: "The company decided to pull out of the hardware market to focus on software.",
      explanation: "« Pull out of » = se retirer de (un marché). « Focus on » = se concentrer sur."
    },
    {
      id: "en-cloze-09",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "économie",
      gapCategory: "vocabulaire",
      sentence: "The new tax is likely to have a knock-___ effect on small businesses.",
      answers: ["on"],
      audioText: "The new tax is likely to have a knock-on effect on small businesses.",
      explanation: "« A knock-on effect » = un effet domino, une répercussion. « Is likely to » = risque de, devrait."
    },
    {
      id: "en-cloze-10",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "politique",
      gapCategory: "vocabulaire",
      sentence: "The minister refused to ___ any comments on the ongoing investigation.",
      answers: ["make"],
      audioText: "The minister refused to make any comments on the ongoing investigation.",
      explanation: "« Make comments » = faire des commentaires. « Ongoing » = en cours."
    },
    {
      id: "en-cloze-11",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "culture",
      gapCategory: "vocabulaire",
      sentence: "The director’s latest film has been widely ___ for its stunning photography.",
      answers: ["praised", "acclaimed", "commended"],
      audioText: "The director’s latest film has been widely praised for its stunning photography.",
      explanation: "« Be praised, acclaimed or commended for » = être salué pour. « Stunning » = époustouflant."
    },
    {
      id: "en-cloze-12",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "littérature",
      gapCategory: "prepositions",
      sentence: "The novel explores memory and loss ___ a deeply personal lens.",
      answers: ["through"],
      audioText: "The novel explores memory and loss through a deeply personal lens.",
      explanation: "« Through a lens » = à travers un prisme. « Loss » = perte (ici, le deuil)."
    },
    {
      id: "en-cloze-13",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "actualité",
      gapCategory: "conjugaison",
      sentence: "By the time the manager arrived, the team ___ already finished the report.",
      answers: ["had"],
      audioText: "By the time the manager arrived, the team had already finished the report.",
      explanation: "Past perfect « had already finished » pour une action achevée avant une autre action passée (« arrived »)."
    },
    {
      id: "en-cloze-14",
      lang: "en",
      type: "cloze",
      cefr: "B1",
      theme: "culture",
      gapCategory: "conjugaison",
      sentence: "She ___ working at the museum since 2021.",
      answers: ["has been"],
      audioText: "She has been working at the museum since 2021.",
      explanation: "Present perfect continuous « has been working » avec « since » + date de début : l’action continue encore aujourd’hui."
    },
    {
      id: "en-cloze-16",
      lang: "en",
      type: "cloze",
      cefr: "B2",
      theme: "économie",
      gapCategory: "conjugaison",
      sentence: "The market ___ (to grow) rapidly after the new policy was announced.",
      answers: ["has grown"],
      audioText: "The market has grown rapidly after the new policy was announced.",
      explanation: "Present perfect 'has grown' : une action passee qui a un resultat dans le present. 'Is growing' serait le present continu, inadapte ici."
    },
    {
      id: "en-order-09",
      lang: "en",
      type: "order",
      cefr: "A2",
      theme: "vie quotidienne",
      gapCategory: "syntaxe",
      tokens: ["I", "usually", "have", "breakfast", "at", "eight", "o'clock", "."],
      audioText: "I usually have breakfast at eight o'clock.",
      explanation: "Adverbe de fréquence « usually » avant le verbe principal « have »."
    },
    {
      id: "en-order-10",
      lang: "en",
      type: "order",
      cefr: "B1",
      theme: "culture",
      gapCategory: "syntaxe",
      tokens: ["The", "museum", "is", "open", "every", "day", "except", "Monday", "."],
      audioText: "The museum is open every day except Monday.",
      explanation: "'Except' = sauf. L'ordre sujet + verbe + complement respecte la syntaxe anglaise."
    },
    {
      id: "en-read-09",
      lang: "en",
      type: "reading",
      cefr: "B1",
      theme: "voyage",
      gapCategory: "comprehension",
      text: "The train to Lisbon departs from platform 4 at 10:15 a.m. Please have your ticket ready before boarding.",
      question: "From which platform does the train to Lisbon depart?",
      options: ["Platform 3", "Platform 4", "Platform 5", "Platform 6"],
      correctIndex: 1,
      explanation: "'Platform 4' est indique dans le texte : 'departs from platform 4'. 'Boarding' = l'embarquement.",
      audioText: "The train to Lisbon departs from platform 4 at 10:15 a.m. Please have your ticket ready before boarding."
    },
    {
      id: "en-order-11",
      lang: "en",
      type: "order",
      cefr: "B2",
      theme: "politique",
      gapCategory: "syntaxe",
      tokens: ["The", "government", "has", "announced", "a", "new", "law", "to", "protect", "the", "environment", "."],
      audioText: "The government has announced a new law to protect the environment.",
      explanation: "'Has announced' = present perfect pour une action recente avec un effet actuel. 'To protect' = pour proteger (finalite)."
    }
  ],

  /* ------------------------------------------------------------------------
     6. Banque d'exercices locaux — PORTUGAIS BRÉSILIEN (pt-BR, A1/A2)
     Règle absolue : uniquement du pt-BR (« você », « ônibus », « celular »,
     « café da manhã », gérondif en -ndo). Jamais de pt-PT.
     ------------------------------------------------------------------------ */
  pt: [
    /* ---------- Compréhension écrite (A1/A2) ---------- */
    {
      id: "pt-read-01",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "famille",
      gapCategory: "comprehension",
      text: "Oi! Meu nome é Ana. Eu moro em Recife com minha família. Todos os domingos, nós almoçamos juntos e minha mãe faz um bolo de chocolate.",
      question: "O que a mãe de Ana faz aos domingos?",
      options: [
        "Ela faz um bolo de chocolate",
        "Ela trabalha no centro",
        "Ela viaja para Recife",
        "Ela estuda inglês"
      ],
      correctIndex: 0,
      explanation: "« Aos domingos » = le dimanche. « Nós almoçamos juntos » = nous déjeunons ensemble. « Bolo » = gâteau.",
      audioText: "Oi! Meu nome é Ana. Eu moro em Recife com minha família. Todos os domingos, nós almoçamos juntos e minha mãe faz um bolo de chocolate."
    },
    {
      id: "pt-read-02",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "transports",
      gapCategory: "comprehension",
      text: "Pedro trabalha no centro da cidade. Ele vai para o trabalho de ônibus, porque o trânsito fica muito ruim de manhã.",
      question: "Como Pedro vai para o trabalho?",
      options: [
        "De carro",
        "De ônibus",
        "De trem",
        "A pé"
      ],
      correctIndex: 1,
      explanation: "« De ônibus » = en bus (pt-BR ; on ne dit pas « autocarro »). « O trânsito fica ruim » = la circulation devient mauvaise.",
      audioText: "Pedro trabalha no centro da cidade. Ele vai para o trabalho de ônibus, porque o trânsito fica muito ruim de manhã."
    },
    {
      id: "pt-read-03",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "alimentation",
      gapCategory: "comprehension",
      text: "No café da manhã, eu como pão com queijo e bebo café com leite. Minha irmã prefere frutas e suco de laranja.",
      question: "O que a irmã prefere?",
      options: [
        "Pão com queijo e café com leite",
        "Frutas e suco de laranja",
        "Café preto sem açúcar",
        "Arroz com feijão"
      ],
      correctIndex: 1,
      explanation: "Au Brésil, le petit-déjeuner se dit « café da manhã » et le jus « suco ». « Prefere » = préfère.",
      audioText: "No café da manhã, eu como pão com queijo e bebo café com leite. Minha irmã prefere frutas e suco de laranja."
    },
    {
      id: "pt-read-04",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "comprehension",
      text: "Hoje está chovendo em São Paulo. Por isso, as pessoas estão usando guarda-chuva nas ruas.",
      question: "Por que as pessoas estão usando guarda-chuva?",
      options: [
        "Porque está fazendo sol",
        "Porque está chovendo",
        "Porque está muito calor",
        "Porque é domingo"
      ],
      correctIndex: 1,
      explanation: "Le gérondif « está chovendo » (= il pleut, en train de pleuvoir) est typique du pt-BR. « Guarda-chuva » = parapluie ; « por isso » = c’est pourquoi.",
      audioText: "Hoje está chovendo em São Paulo. Por isso, as pessoas estão usando guarda-chuva nas ruas."
    },
    {
      id: "pt-read-05",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "faux-amis",
      gapCategory: "faux-amis",
      text: "Na biblioteca da escola, os alunos podem pegar livros emprestados. A entrada é livre para todos os moradores.",
      question: "O que é livre na biblioteca?",
      options: [
        "Os livros",
        "A entrada",
        "A escola",
        "A biblioteca"
      ],
      correctIndex: 1,
      explanation: "Faux-amis : « livro » = livre (l’objet), tandis que « livre » = libre ou gratuit. « Emprestados » = empruntés.",
      audioText: "Na biblioteca da escola, os alunos podem pegar livros emprestados. A entrada é livre para todos os moradores."
    },
    {
      id: "pt-read-06",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "comprehension",
      text: "Domingo é o dia de limpar a casa. Eu lavo a louça e meu irmão passa o aspirador. Depois, nós assistimos a um filme juntos.",
      question: "O que o irmão faz?",
      options: [
        "Ele lava a louça",
        "Ele passa o aspirador",
        "Ele cozinha o almoço",
        "Ele assiste à televisão sozinho"
      ],
      correctIndex: 1,
      explanation: "« Lavar a louça » = faire la vaisselle ; « passar o aspirador » = passer l’aspirateur ; « assistimos a um filme » = nous regardons un film.",
      audioText: "Domingo é o dia de limpar a casa. Eu lavo a louça e meu irmão passa o aspirador. Depois, nós assistimos a um filme juntos."
    },
    {
      id: "pt-read-07",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "comprehension",
      text: "Maria foi ao supermercado comprar frutas, mas esqueceu o dinheiro em casa. Por sorte, o caixa aceitou o pagamento pelo celular.",
      question: "Como Maria pagou as compras?",
      options: [
        "Com dinheiro em espécie",
        "Com um cartão de crédito",
        "Pelo celular",
        "Ela não pagou as compras"
      ],
      correctIndex: 2,
      explanation: "« Por sorte » = heureusement. « O caixa » désigne ici la caisse ou le caissier ; « pelo celular » = par téléphone portable (pt-BR, pas « telemóvel »).",
      audioText: "Maria foi ao supermercado comprar frutas, mas esqueceu o dinheiro em casa. Por sorte, o caixa aceitou o pagamento pelo celular."
    },
    {
      id: "pt-read-08",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "travail",
      gapCategory: "comprehension",
      text: "João acorda às seis da manhã e estuda português antes do trabalho. Ele quer falar bem a língua para conseguir um emprego melhor.",
      question: "Por que João estuda português?",
      options: [
        "Para viajar para Portugal",
        "Para conseguir um emprego melhor",
        "Porque o trabalho começa às seis",
        "Para ajudar os amigos"
      ],
      correctIndex: 1,
      explanation: "« Para + infinitif » exprime le but. « Antes do trabalho » = avant le travail ; « emprego » = emploi.",
      audioText: "João acorda às seis da manhã e estuda português antes do trabalho. Ele quer falar bem a língua para conseguir um emprego melhor."
    },
    {
      id: "pt-read-09",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "loisirs",
      gapCategory: "comprehension",
      text: "No sábado, eu e meus amigos vamos à praia. Levamos protetor solar, água e uma bola. À tarde, vamos comer sorvete na beira-mar.",
      question: "O que eles vão comer à tarde?",
      options: [
        "Pão de queijo",
        "Sorvete",
        "Peixe assado",
        "Frutas"
      ],
      correctIndex: 1,
      explanation: "« Sorvete » = glace (pt-BR). « À tarde » = l’après-midi ; « na beira-mar » = au bord de la mer.",
      audioText: "No sábado, eu e meus amigos vamos à praia. Levamos protetor solar, água e uma bola. À tarde, vamos comer sorvete na beira-mar."
    },
    {
      id: "pt-read-10",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "famille",
      gapCategory: "comprehension",
      text: "Amanhã é o aniversário da minha avó. Ela vai fazer oitenta anos. Nós estamos preparando uma festa com bolo, música e muitos convidados.",
      question: "Quantos anos a avó vai fazer?",
      options: [
        "Sessenta anos",
        "Setenta anos",
        "Oitenta anos",
        "Noventa anos"
      ],
      correctIndex: 2,
      explanation: "« Oitenta » = quatre-vingts. « Estamos preparando » est un gérondif pt-BR : nous sommes en train de préparer.",
      audioText: "Amanhã é o aniversário da minha avó. Ela vai fazer oitenta anos. Nós estamos preparando uma festa com bolo, música e muitos convidados."
    },
    {
      id: "pt-read-11",
      lang: "pt",
      type: "reading",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "comprehension",
      text: "A padaria da esquina abre às seis e fecha às oito da noite. Lá você encontra pão fresquinho, café e bolos caseiros.",
      question: "Até que horas a padaria fica aberta?",
      options: [
        "Até as seis da manhã",
        "Até as oito da noite",
        "Até o meio-dia",
        "Até as dez da noite"
      ],
      correctIndex: 1,
      explanation: "« Padaria » = boulangerie ; « esquina » = coin de rue ; « fresquinho » = tout frais ; « caseiro » = fait maison.",
      audioText: "A padaria da esquina abre às seis e fecha às oito da noite. Lá você encontra pão fresquinho, café e bolos caseiros."
    },
    {
      id: "pt-read-12",
      lang: "pt",
      type: "reading",
      cefr: "A2",
      theme: "loisirs",
      gapCategory: "comprehension",
      text: "Nas férias, Carlos e a família viajam para o interior. Eles gostam de visitar fazendas e andar a cavalo. Carlos está aprendendo a nadar no rio.",
      question: "O que Carlos está aprendendo a fazer?",
      options: [
        "Andar a cavalo",
        "Nadar no rio",
        "Visitar fazendas",
        "Cozinhar"
      ],
      correctIndex: 1,
      explanation: "« Nas férias » = pendant les vacances ; « o interior » = l’intérieur du pays, la campagne ; « está aprendendo a nadar » = il est en train d’apprendre à nager.",
      audioText: "Nas férias, Carlos e a família viajam para o interior. Eles gostam de visitar fazendas e andar a cavalo. Carlos está aprendendo a nadar no rio."
    },

    /* ---------- Remise dans l'ordre (A1/A2) ---------- */
    {
      id: "pt-order-01",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "famille",
      gapCategory: "syntaxe",
      tokens: ["Eu", "moro", "em", "Brasília", "com", "minha", "família."],
      audioText: "Eu moro em Brasília com minha família.",
      explanation: "Ordre standard : sujet + verbe + complément. « Com » = avec ; « minha família » = ma famille."
    },
    {
      id: "pt-order-02",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "alimentation",
      gapCategory: "prepositions",
      tokens: ["Você", "gosta", "de", "café", "com", "leite?"],
      audioText: "Você gosta de café com leite?",
      explanation: "« Gostar de » = aimer. « Café com leite » = café au lait. Avec « você », le verbe reste à la 3e personne : gosta."
    },
    {
      id: "pt-order-03",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "conjugaison",
      tokens: ["Nós", "estamos", "aprendendo", "português", "brasileiro."],
      audioText: "Nós estamos aprendendo português brasileiro.",
      explanation: "« Estar + gérondif (-ndo) » = être en train de. Forme typique du pt-BR : « estamos aprendendo »."
    },
    {
      id: "pt-order-04",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "transports",
      gapCategory: "prepositions",
      tokens: ["Meu", "irmão", "vai", "de", "ônibus", "para", "o", "trabalho."],
      audioText: "Meu irmão vai de ônibus para o trabalho.",
      explanation: "« Ir de ônibus » = aller en bus. « Para o trabalho » = au travail."
    },
    {
      id: "pt-order-05",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "syntaxe",
      tokens: ["A", "padaria", "abre", "às", "seis", "da", "manhã."],
      audioText: "A padaria abre às seis da manhã.",
      explanation: "« Abrir » = ouvrir ; « às seis » = à six heures ; « da manhã » = du matin."
    },
    {
      id: "pt-order-06",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "alimentation",
      gapCategory: "syntaxe",
      tokens: ["Eu", "não", "tomo", "café", "à", "noite."],
      audioText: "Eu não tomo café à noite.",
      explanation: "En portugais, la négation se place avant le verbe : « não tomo ». « À noite » = le soir."
    },
    {
      id: "pt-order-07",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "loisirs",
      gapCategory: "conjugaison",
      tokens: ["Eles", "vão", "viajar", "para", "a", "praia", "no", "sábado."],
      audioText: "Eles vão viajar para a praia no sábado.",
      explanation: "« Ir + infinitif » exprime le futur proche : « vão viajar » = ils vont voyager. « No sábado » = samedi."
    },
    {
      id: "pt-order-08",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "syntaxe",
      tokens: ["Onde", "você", "está", "morando", "agora?"],
      audioText: "Onde você está morando agora?",
      explanation: "Question avec « onde » ; « está morando » = gérondif pt-BR (en train d’habiter). « Agora » = maintenant."
    },
    {
      id: "pt-order-09",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "famille",
      gapCategory: "vocabulaire",
      tokens: ["Minha", "mãe", "faz", "um", "bolo", "muito", "gostoso."],
      audioText: "Minha mãe faz um bolo muito gostoso.",
      explanation: "« Fazer » = faire ; « gostoso » = délicieux (très courant au Brésil)."
    },
    {
      id: "pt-order-10",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "syntaxe",
      tokens: ["Nós", "precisamos", "comprar", "pão", "e", "leite", "hoje."],
      audioText: "Nós precisamos comprar pão e leite hoje.",
      explanation: "« Precisar » + infinitif sans préposition : « precisamos comprar ». « Hoje » = aujourd’hui."
    },
    {
      id: "pt-order-11",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "vocabulaire",
      tokens: ["Você", "pode", "falar", "mais", "devagar,", "por", "favor?"],
      audioText: "Você pode falar mais devagar, por favor?",
      explanation: "« Poder + infinitif » = pouvoir faire quelque chose. « Mais devagar » = plus lentement ; « por favor » = s’il vous plaît."
    },
    {
      id: "pt-order-12",
      lang: "pt",
      type: "order",
      cefr: "A1",
      theme: "faux-amis",
      gapCategory: "faux-amis",
      tokens: ["Eu", "gosto", "de", "ler", "livros", "antes", "de", "dormir."],
      audioText: "Eu gosto de ler livros antes de dormir.",
      explanation: "« Gostar de + infinitif » = aimer faire. « Antes de + infinitif » = avant de. « Livros » = livres (faux-ami avec « livres » = libres ou gratuits)."
    },

    /* ---------- Textes à trous (A1) ---------- */
    {
      id: "pt-cloze-01",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "conjugaison",
      sentence: "Eu ___ brasileiro e moro no Rio de Janeiro.",
      answers: ["sou"],
      audioText: "Eu sou brasileiro e moro no Rio de Janeiro.",
      explanation: "Verbe « ser » au présent : eu sou, você é, nós somos. Pour la nationalité et l’origine."
    },
    {
      id: "pt-cloze-02",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "conjugaison",
      sentence: "Você ___ em São Paulo?",
      answers: ["mora"],
      audioText: "Você mora em São Paulo?",
      explanation: "« Morar » = habiter. Avec « você », le verbe est à la 3e personne du singulier : você mora."
    },
    {
      id: "pt-cloze-03",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "conjugaison",
      sentence: "Nós ___ estudando português juntos.",
      answers: ["estamos"],
      audioText: "Nós estamos estudando português juntos.",
      explanation: "« Estar » au présent : nós estamos. Suivi du gérondif « estudando » (pt-BR)."
    },
    {
      id: "pt-cloze-04",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "alimentation",
      gapCategory: "prepositions",
      sentence: "Eu gosto ___ café com leite.",
      answers: ["de"],
      audioText: "Eu gosto de café com leite.",
      explanation: "« Gostar de » = aimer. On n’oublie jamais la préposition : gosto de café."
    },
    {
      id: "pt-cloze-05",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "transports",
      gapCategory: "prepositions",
      sentence: "Ela vai ___ trem para o trabalho.",
      answers: ["de"],
      audioText: "Ela vai de trem para o trabalho.",
      explanation: "Moyen de transport : « de trem » = en train (pt-BR, pas « comboio »)."
    },
    {
      id: "pt-cloze-06",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "prepositions",
      sentence: "Meu aniversário é ___ março.",
      answers: ["em"],
      audioText: "Meu aniversário é em março.",
      explanation: "Pour les mois et les dates, on utilise « em » : em março = en mars."
    },
    {
      id: "pt-cloze-07",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "loisirs",
      gapCategory: "prepositions",
      sentence: "Nós vamos ___ praia no domingo.",
      answers: ["à", "para a"],
      audioText: "Nós vamos à praia no domingo.",
      explanation: "Le verbe « ir » est suivi de la préposition « a » : ir à praia. Au Brésil, on dit très souvent aussi « para a praia »."
    },
    {
      id: "pt-cloze-08",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "famille",
      gapCategory: "conjugaison",
      sentence: "Você ___ dezessete anos?",
      answers: ["tem"],
      audioText: "Você tem dezessete anos?",
      explanation: "Pour l’âge, le portugais utilise « ter » (avoir) : você tem dezessete anos = tu as dix-sept ans."
    },
    {
      id: "pt-cloze-09",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "alimentation",
      gapCategory: "vocabulaire",
      sentence: "Eu ___ café da manhã às sete horas.",
      answers: ["tomo"],
      audioText: "Eu tomo café da manhã às sete horas.",
      explanation: "Au Brésil, on « toma café da manhã » : prendre le petit-déjeuner. On dit « café da manhã », et non « pequeno-almoço »."
    },
    {
      id: "pt-cloze-10",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "loisirs",
      gapCategory: "conjugaison",
      sentence: "Eles ___ assistindo a um filme agora.",
      answers: ["estão"],
      audioText: "Eles estão assistindo a um filme agora.",
      explanation: "« Estar » au présent : eles estão. « Estão assistindo » = ils sont en train de regarder (gérondif pt-BR)."
    },
    {
      id: "pt-cloze-11",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "faux-amis",
      gapCategory: "faux-amis",
      sentence: "Na biblioteca, os alunos pegam ___ emprestados.",
      answers: ["livros"],
      audioText: "Na biblioteca, os alunos pegam livros emprestados.",
      explanation: "« Livros » = livres (les livres). Faux-ami avec « livres » qui signifie libres ou gratuits en portugais."
    },
    {
      id: "pt-cloze-12",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "vocabulaire",
      sentence: "Desculpe, você pode falar mais ___ ?",
      answers: ["devagar"],
      audioText: "Desculpe, você pode falar mais devagar?",
      explanation: "« Devagar » = lentement. « Desculpe » = excusez-moi ; « pode falar » = pouvez-vous parler."
    },
    {
      id: "pt-cloze-13",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "vie quotidienne",
      gapCategory: "prepositions",
      sentence: "O banheiro fica ___ esquerda.",
      answers: ["à"],
      audioText: "O banheiro fica à esquerda.",
      explanation: "« Ficar à esquerda » = être à gauche. « O banheiro » = les toilettes (pt-BR, pas « casa de banho »)."
    },
    {
      id: "pt-cloze-14",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "transports",
      gapCategory: "conjugaison",
      sentence: "Minha irmã ___ de ônibus para a escola todos os dias.",
      answers: ["vai"],
      audioText: "Minha irmã vai de ônibus para a escola todos os dias.",
      explanation: "« Ir » au présent avec « ela » : ela vai. « Todos os dias » = tous les jours."
    },
    {
      id: "pt-cloze-15",
      lang: "pt",
      type: "cloze",
      cefr: "A1",
      theme: "loisirs",
      gapCategory: "vocabulaire",
      sentence: "Esse filme é muito ___ ; eu adorei!",
      answers: ["legal", "bacana"],
      audioText: "Esse filme é muito legal; eu adorei!",
      explanation: "« Legal » ou « bacana » = sympa, super (pt-BR). « Adorei » = j’ai adoré."
    }
  ]
};

/* --------------------------------------------------------------------------
   7. Sujets de défis d'expression écrite (corrigé indicatif hors-ligne)
   -------------------------------------------------------------------------- */

export const WRITING_PROMPTS = {
  en: [
    {
      id: "en-write-01",
      lang: "en",
      theme: "cybersécurité",
      cefr: "B1",
      instruction: "Écris 2 à 3 phrases en anglais.",
      prompt: "Tu reçois un e-mail qui te demande de confirmer ton mot de passe. Explique pourquoi ce message est suspect et ce que tu fais.",
      modelAnswer: "The email asks me to confirm my password, which is a red flag. A legitimate company would never request it by email, so I will delete the message and report it as phishing.",
      keyPoints: [
        "Utilise « which » ou « because » pour expliquer pourquoi c’est suspect.",
        "Exprime ce que tu vas faire : « I will delete… » ou « I am going to report… ».",
        "Vocabulaire utile : phishing, red flag, legitimate, request."
      ]
    },
    {
      id: "en-write-02",
      lang: "en",
      theme: "technologie",
      cefr: "B1",
      instruction: "Écris 2 à 3 phrases en anglais.",
      prompt: "Décris une application que tu utilises chaque jour et explique pourquoi elle t’est utile.",
      modelAnswer: "I use a note-taking app every day because it keeps my ideas organised. Whenever I think of something important, I write it down on my phone so I do not forget it.",
      keyPoints: [
        "Présent simple pour une habitude.",
        "« Because » ou « so » pour expliquer la cause et la conséquence.",
        "Vocabulaire utile : note-taking app, organised, write down."
      ]
    },
    {
      id: "en-write-03",
      lang: "en",
      theme: "culture",
      cefr: "B1",
      instruction: "Écris 2 à 3 phrases en anglais.",
      prompt: "Parle d’un film ou d’un livre qui t’a marqué(e).",
      modelAnswer: "The book that impressed me most was a short novel about a family living by the sea. What stayed with me was its quiet ending, which made me think about memory for days.",
      keyPoints: [
        "Utilise le past simple et « that / which » pour donner des détails.",
        "Exprime ton ressenti : « What stayed with me was… ».",
        "Vocabulaire utile : impressed, ending, memory."
      ]
    },
    {
      id: "en-write-04",
      lang: "en",
      theme: "économie",
      cefr: "B2",
      instruction: "Écris 3 à 4 phrases en anglais.",
      prompt: "Explique un avantage et un inconvénient du télétravail pour les entreprises.",
      modelAnswer: "Remote work can reduce costs, since companies need less office space and employees spend less time commuting. However, it may weaken team spirit and make it harder to train new staff. In my view, the key is to combine remote days with regular face-to-face meetings.",
      keyPoints: [
        "Structure : « On the one hand… On the other hand… ».",
        "Introduis une nuance avec « however » ou « although ».",
        "Vocabulaire utile : commuting, office space, team spirit, face-to-face."
      ]
    },
    {
      id: "en-write-05",
      lang: "en",
      theme: "politique",
      cefr: "B2",
      instruction: "Écris 3 à 4 phrases en anglais.",
      prompt: "Dis si les voitures devraient être interdites dans le centre-ville et pourquoi.",
      modelAnswer: "Banning cars from the city centre would drastically reduce air pollution and make the streets safer for pedestrians and cyclists. Admittedly, some shop owners fear losing customers who live too far away to walk. This is why the council should test the measure for a limited period before making it permanent.",
      keyPoints: [
        "Exprime ton opinion puis concède un point avec « admittedly » ou « although ».",
        "Utilise le conditionnel « would » pour imaginer les conséquences.",
        "Vocabulaire utile : banning, pedestrians, cyclists, test a measure."
      ]
    },
    {
      id: "en-write-06",
      lang: "en",
      theme: "littérature",
      cefr: "B2",
      instruction: "Écris 3 à 4 phrases en anglais.",
      prompt: "Explique selon toi ce qui fait la force d’un bon roman.",
      modelAnswer: "For me, the strength of a good novel lies in its characters rather than its plot. When the writer leaves some things unsaid, readers are invited to use their own imagination. That is why a spare style can sometimes be more powerful than a dramatic story.",
      keyPoints: [
        "Emploie « lies in » et « rather than » pour opposer deux idées.",
        "Explique une conséquence avec « that is why » ou « because ».",
        "Vocabulaire utile : plot, characters, unsaid, spare style."
      ]
    }
  ],

  pt: [
    {
      id: "pt-write-01",
      lang: "pt",
      theme: "famille",
      cefr: "A1",
      instruction: "Écris 2 à 3 phrases simples en portugais brésilien.",
      prompt: "Présente-toi : comment tu t’appelles, où tu habites et avec qui.",
      modelAnswer: "Oi! Eu me chamo Alex. Eu moro em Fortaleza com minha família. Eu tenho um irmão e uma irmã.",
      keyPoints: [
        "Utilise « Eu me chamo… » ou « Meu nome é… ».",
        "« Eu moro em… » + ville ; « com » = avec.",
        "Vocabulaire utile : família, irmão, irmã."
      ]
    },
    {
      id: "pt-write-02",
      lang: "pt",
      theme: "alimentation",
      cefr: "A1",
      instruction: "Écris 2 à 3 phrases simples en portugais brésilien.",
      prompt: "Dis ce que tu prends au petit-déjeuner et ce que tu aimes boire.",
      modelAnswer: "No café da manhã, eu como pão com queijo e bebo café com leite. Eu gosto muito de suco de laranja.",
      keyPoints: [
        "« No café da manhã » = au petit-déjeuner (pt-BR).",
        "« Eu como… e bebo… » pour énumérer.",
        "Vocabulaire utile : pão, queijo, café com leite, suco de laranja."
      ]
    },
    {
      id: "pt-write-03",
      lang: "pt",
      theme: "vie quotidienne",
      cefr: "A1",
      instruction: "Écris 2 à 3 phrases simples en portugais brésilien.",
      prompt: "Raconte ce que tu fais le samedi (matin et après-midi).",
      modelAnswer: "No sábado, eu acordo às oito da manhã e tomo café com minha família. À tarde, eu vou à praia com meus amigos e a gente conversa muito.",
      keyPoints: [
        "Utilise des verbes du quotidien au présent : acordo, tomo, vou.",
        "« De manhã » = le matin ; « à tarde » = l’après-midi.",
        "Astuce pt-BR : « a gente » + verbe à la 3e personne est très courant."
      ]
    },
    {
      id: "pt-write-04",
      lang: "pt",
      theme: "transports",
      cefr: "A1",
      instruction: "Écris 2 à 3 phrases simples en portugais brésilien.",
      prompt: "Explique comment tu vas au travail ou à l’école et combien de temps ça prend.",
      modelAnswer: "Eu vou para o trabalho de ônibus todos os dias. O trajeto leva mais ou menos trinta minutos. Às vezes, eu vou de metrô porque é mais rápido.",
      keyPoints: [
        "Moyen de transport : « de ônibus », « de metrô », « a pé ».",
        "« Levar » pour la durée : leva trinta minutos.",
        "Vocabulaire utile : todos os dias, às vezes, rápido."
      ]
    },
    {
      id: "pt-write-05",
      lang: "pt",
      theme: "loisirs",
      cefr: "A1",
      instruction: "Écris 2 à 3 phrases simples en portugais brésilien.",
      prompt: "Parle de ce que tu aimes faire pendant les vacances.",
      modelAnswer: "Nas férias, eu gosto de viajar para o interior com minha família. Nós visitamos fazendas e andamos a cavalo. Eu também gosto de comer sorvete na praia.",
      keyPoints: [
        "« Gostar de + infinitif » = aimer faire.",
        "« Nas férias » = pendant les vacances.",
        "Vocabulaire utile : viajar, praia, sorvete, família."
      ]
    },
    {
      id: "pt-write-06",
      lang: "pt",
      theme: "faux-amis",
      cefr: "A2",
      instruction: "Écris 3 à 4 phrases simples en portugais brésilien.",
      prompt: "Décris ta maison ou ton appartement et ce qu’il y a dans ton quartier.",
      modelAnswer: "Eu moro em um apartamento pequeno no centro. Na minha rua, tem uma padaria, uma farmácia e um ponto de ônibus. Perto da minha casa, também tem uma biblioteca onde eu pego livros emprestados. A entrada é livre e eu adoro ler lá.",
      keyPoints: [
        "« Tem… » pour dire « il y a » (très courant au Brésil).",
        "N’oublie pas le faux-ami : « livros » = livres, « livre » = libre ou gratuit.",
        "Vocabulaire utile : apartamento, rua, padaria, ponto de ônibus, biblioteca."
      ]
    }
  ]
};

/* --------------------------------------------------------------------------
   8. Petites fonctions utilitaires (sans état)
   -------------------------------------------------------------------------- */

/** Renvoie la configuration d'un parcours, ou null si l'identifiant est inconnu. */
export function getTrack(trackId) {
  return Object.prototype.hasOwnProperty.call(TRACKS, trackId) ? TRACKS[trackId] : null;
}

/** Renvoie les 8 questions de diagnostic d'un parcours. */
export function getOnboarding(trackId) {
  return Array.isArray(ONBOARDING[trackId]) ? ONBOARDING[trackId] : [];
}

/** Renvoie la banque d'exercices locale d'un parcours. */
export function getBank(trackId) {
  return Array.isArray(BANK[trackId]) ? BANK[trackId] : [];
}

/** Renvoie les sujets de défis d'écriture d'un parcours. */
export function getWritingPrompts(trackId) {
  return Array.isArray(WRITING_PROMPTS[trackId]) ? WRITING_PROMPTS[trackId] : [];
}

/** Position d'un niveau CECRL dans CEFR_ORDER (0 = A1). */
export function getCefrIndex(cefr) {
  const index = CEFR_ORDER.indexOf(cefr);
  return index === -1 ? 0 : index;
}

/** Libellé français d'une catégorie de lacune. */
export function getGapCategoryLabel(categoryId) {
  const found = GAP_CATEGORIES.find((category) => category.id === categoryId);
  return found ? found.label : "Autre";
}
