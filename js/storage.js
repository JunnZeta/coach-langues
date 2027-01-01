/**
 * storage.js — Persistance locale de Coach Langues IA.
 *
 * Rôle :
 * - encapsuler TOUS les accès à localStorage (aucun autre module ne doit y toucher) ;
 * - fournir un schéma par défaut et une migration douce par `schemaVersion` ;
 * - assainir systématiquement les données relues ou importées (whitelist de clés,
 *   bornage des nombres et des chaînes, protection contre la pollution de prototype) ;
 * - gérer l'export / l'import de la progression SANS jamais inclure la clé API.
 *
 * Deux clés distinctes sont utilisées :
 * - coachLangues.v1.progress : parcours, SRS, lacunes, historique (exportable) ;
 * - coachLangues.v1.settings : configuration API et préférences (jamais exportée).
 */

export const KEYS = Object.freeze({
  progress: "coachLangues.v1.progress",
  settings: "coachLangues.v1.settings"
});

export const SCHEMA_VERSION = 1;
export const EXPORT_FORMAT = "coach-langues";
export const EXPORT_VERSION = 1;

export const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
export const DEFAULT_MODEL = "openrouter/free";
export const DEFAULT_FALLBACK_BASE_URL = "https://api.mistral.ai/v1";
export const DEFAULT_FALLBACK_MODEL = "mistral-small-latest";

// Known AI providers compatible with OpenAI API format
export const KNOWN_PROVIDERS = Object.freeze({
  openrouter: {
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openrouter/free",
    url: "https://openrouter.ai"
  },
  groq: {
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "openai/gpt-oss-120b",
    url: "https://groq.com"
  },
  mistral: {
    name: "Mistral AI",
    baseUrl: "https://api.mistral.ai/v1",
    model: "mistral-small-latest",
    url: "https://mistral.ai"
  }
});

// Ancien modèle par défaut, souvent saturé (HTTP 429) : migré automatiquement.
const LEGACY_DEFAULT_MODEL = "z-ai/glm-5.3:free";

const TRACK_IDS = ["en", "pt"];
const CEFR_VALUES = new Set(["A1", "A2", "B1", "B2", "C1"]);
const RATINGS = new Set(["again", "hard", "good", "easy"]);
const GAP_SOURCES = new Set(["ai", "session"]);
const EXERCISE_TYPES = new Set(["reading", "order", "cloze", "free"]);
const HISTORY_MODES = new Set(["session", "writing"]);
const ERROR_SOURCES = new Set(["session", "writing", "ai"]);
const MAX_ERRORS = 300;
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const MAX_SRS_ITEMS = 1000;
const MAX_GAPS = 200;
const MAX_CUSTOM_EXERCISES = 50;
const MAX_HISTORY = 30;
const MAX_FUTURE_TIMESTAMP = 4102444800000; // 1er janvier 2100 (borne haute des dates)
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_RE = /^[a-z0-9-]{1,40}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

/** Valeurs par défaut des réglages (la clé API reste toujours vide). */
export const DEFAULT_SETTINGS = Object.freeze({
  api: Object.freeze({
    baseUrl: DEFAULT_BASE_URL,
    model: DEFAULT_MODEL,
    apiKey: ""
  }),
  fallbackApi: Object.freeze({
    baseUrl: DEFAULT_FALLBACK_BASE_URL,
    model: DEFAULT_FALLBACK_MODEL,
    apiKey: ""
  }),
  prefs: Object.freeze({
    voiceEnabled: true,
    ttsRate: 1.0, // 0.75, 1.0, 1.25
    sessionThemes: [] // tableau d'IDs de thèmes sélectionnés (ex: ["daily", "travel", "work"])
  })
});

/* --------------------------------------------------------------------------
   Accès bas niveau au stockage (avec repli mémoire si localStorage échoue)
   -------------------------------------------------------------------------- */

const memoryStore = new Map();
let storageAvailableCache = null;

function hasLocalStorage() {
  if (storageAvailableCache !== null) return storageAvailableCache;
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      storageAvailableCache = false;
      return false;
    }
    const probeKey = "__coachLangues_probe__";
    window.localStorage.setItem(probeKey, "1");
    window.localStorage.removeItem(probeKey);
    storageAvailableCache = true;
  } catch {
    storageAvailableCache = false;
  }
  return storageAvailableCache;
}

/** Indique si localStorage est réellement utilisable (false = mode mémoire éphémère). */
export function isStorageAvailable() {
  return hasLocalStorage();
}

function readRaw(key) {
  if (memoryStore.has(key)) return memoryStore.get(key);
  if (hasLocalStorage()) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Écrit une valeur brute. Retourne true si l'écriture a atteint localStorage,
 * false si elle est restée en mémoire (quota dépassé ou stockage indisponible).
 */
function writeRaw(key, value) {
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(key, value);
      memoryStore.delete(key);
      return true;
    } catch {
      // Quota dépassé ou stockage bloqué : on bascule sur le repli mémoire.
    }
  }
  memoryStore.set(key, value);
  return false;
}

function readJson(key) {
  const raw = readRaw(key);
  if (typeof raw !== "string" || raw === "") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return false;
  }
  return writeRaw(key, serialized);
}

/* --------------------------------------------------------------------------
   Petits utilitaires d'assainissement
   -------------------------------------------------------------------------- */

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSafeId(value) {
  return typeof value === "string" && !DANGEROUS_KEYS.has(value) && ID_RE.test(value);
}

/** Chaîne nettoyée et tronquée. Retourne `fallback` si la valeur n'est pas une chaîne. */
function boundedString(value, maxLength, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.trim().slice(0, maxLength);
}

/** Entier borné. Refuse tout ce qui n'est pas un nombre fini (pas de coercition implicite). */
function boundedInt(value, min, max, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const n = Math.trunc(value);
  return Math.min(max, Math.max(min, n));
}

/** Horodatage epoch (ms) borné entre 0 et l'an 2100. */
function boundedTimestamp(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(MAX_FUTURE_TIMESTAMP, Math.max(0, Math.trunc(value)));
}

function isDateKey(value) {
  return typeof value === "string" && DATE_KEY_RE.test(value);
}

/** Tableau de chaînes non vides, borné en nombre d'éléments et en longueur. */
function boundedStringArray(value, minItems, maxItems, maxLength) {
  if (!Array.isArray(value)) return null;
  const result = [];
  for (const entry of value) {
    if (result.length >= maxItems) break;
    if (typeof entry !== "string") continue;
    const clean = entry.trim().slice(0, maxLength);
    if (clean) result.push(clean);
  }
  return result.length >= minItems ? result : null;
}

/* --------------------------------------------------------------------------
   Schémas par défaut
   -------------------------------------------------------------------------- */

/** Progression vierge pour un parcours (Anglais ou Portugais brésilien). */
export function createDefaultTrackProgress() {
  return {
    onboarding: {
      done: false,
      reading: null,
      writing: null
    },
    srs: {},
    gaps: [],
    customExercises: [],
    history: [],
    errors: [],
    seenSentences: [],
    stats: {
      streak: { current: 0, best: 0, lastDate: null },
      totalExercises: 0,
      totalCorrect: 0
    }
  };
}

/** Progression vierge complète (les deux parcours sont totalement isolés). */
export function createDefaultProgress() {
  return {
    schemaVersion: SCHEMA_VERSION,
    activeTrack: null,
    tracks: {
      en: createDefaultTrackProgress(),
      pt: createDefaultTrackProgress()
    }
  };
}

function createDefaultSettings() {
  return {
    api: {
      baseUrl: DEFAULT_BASE_URL,
      model: DEFAULT_MODEL,
      apiKey: ""
    },
    fallbackApi: {
      baseUrl: DEFAULT_FALLBACK_BASE_URL,
      model: DEFAULT_FALLBACK_MODEL,
      apiKey: ""
    },
    prefs: {
      voiceEnabled: true
    }
  };
}

/* --------------------------------------------------------------------------
   Assainissement de la progression
   -------------------------------------------------------------------------- */

function sanitizeLevelProfile(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.cefr !== "string" || !CEFR_VALUES.has(raw.cefr)) return null;
  return {
    cefr: raw.cefr,
    score: boundedInt(raw.score, 0, 100, 0)
  };
}

function sanitizeOnboarding(raw) {
  if (!isPlainObject(raw)) {
    return { done: false, reading: null, writing: null };
  }
  const reading = sanitizeLevelProfile(raw.reading);
  const writing = sanitizeLevelProfile(raw.writing);
  return {
    done: raw.done === true && reading !== null && writing !== null,
    reading,
    writing
  };
}

function sanitizeSrs(raw) {
  const result = {};
  if (!isPlainObject(raw)) return result;
  let count = 0;
  for (const [itemId, entry] of Object.entries(raw)) {
    if (count >= MAX_SRS_ITEMS) break;
    if (!isSafeId(itemId) || !isPlainObject(entry)) continue;
    result[itemId] = {
      level: boundedInt(entry.level, 0, 3, 0),
      dueAt: boundedTimestamp(entry.dueAt),
      failCount: boundedInt(entry.failCount, 0, 100000, 0),
      lastRating: RATINGS.has(entry.lastRating) ? entry.lastRating : null,
      lastSeenAt: boundedTimestamp(entry.lastSeenAt)
    };
    count += 1;
  }
  return result;
}

function sanitizeGaps(raw) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  for (let index = 0; index < raw.length && result.length < MAX_GAPS; index += 1) {
    const entry = raw[index];
    if (!isPlainObject(entry)) continue;
    const label = boundedString(entry.label, 120);
    if (!label) continue;
    const category =
      typeof entry.category === "string" && SLUG_RE.test(entry.category)
        ? entry.category
        : "autre";
    result.push({
      id: isSafeId(entry.id) ? entry.id : `gap-${index + 1}`,
      category,
      label,
      count: boundedInt(entry.count, 1, 100000, 1),
      lastSeenAt: boundedTimestamp(entry.lastSeenAt),
      source: GAP_SOURCES.has(entry.source) ? entry.source : "session"
    });
  }
  return result;
}

/**
 * Valide et reconstruit un exercice personnalisé (généré par IA ou importé).
 * Le `lang` est toujours forcé sur le parcours cible : aucune fuite entre EN et pt-BR.
 */
export function sanitizeCustomExercise(raw, trackId) {
  if (!TRACK_IDS.includes(trackId) || !isPlainObject(raw)) return null;
  if (!isSafeId(raw.id)) return null;
  if (!EXERCISE_TYPES.has(raw.type)) return null;

  const type = raw.type;
  const fallbackCefr = trackId === "pt" ? "A1" : "B1";
  const cefr =
    typeof raw.cefr === "string" && CEFR_VALUES.has(raw.cefr) ? raw.cefr : fallbackCefr;
  const gapCategory =
    typeof raw.gapCategory === "string" && SLUG_RE.test(raw.gapCategory)
      ? raw.gapCategory
      : "vocabulaire";

  const base = {
    id: raw.id,
    lang: trackId,
    type,
    cefr,
    theme: boundedString(raw.theme, 60, ""),
    gapCategory,
    explanation: boundedString(raw.explanation, 800, "")
  };

  if (type === "reading") {
    const text = boundedString(raw.text, 1500);
    const question = boundedString(raw.question, 300);
    const options = boundedStringArray(raw.options, 2, 5, 220);
    if (!text || !question || !options) return null;
    const correctIndex = boundedInt(raw.correctIndex, 0, options.length - 1, 0);
    const audioText = boundedString(raw.audioText, 1500, "") || text;
    return { ...base, text, question, options, correctIndex, audioText };
  }

  if (type === "order") {
    const tokens = boundedStringArray(raw.tokens, 2, 24, 60);
    if (!tokens) return null;
    const audioText = boundedString(raw.audioText, 800, "") || tokens.join(" ");
    return { ...base, tokens, audioText };
  }

  if (type === "free") {
    const prompt = boundedString(raw.prompt, 600);
    const modelAnswer = boundedString(raw.modelAnswer, 1200);
    if (!prompt || !modelAnswer) return null;
    const instruction =
      boundedString(raw.instruction, 300, "") ||
      "Rédige ta réponse en quelques phrases dans la langue cible.";
    const keyPoints = boundedStringArray(raw.keyPoints, 0, 5, 220) || [];
    const minWords = boundedInt(raw.minWords, 5, 120, trackId === "pt" ? 12 : 20);
    const audioText = boundedString(raw.audioText, 1200, "");
    const item = { ...base, instruction, prompt, minWords, keyPoints, modelAnswer };
    if (audioText) item.audioText = audioText;
    return item;
  }

  // Type "cloze"
  const sentence = boundedString(raw.sentence, 800);
  const answers = boundedStringArray(raw.answers, 1, 6, 120);
  if (!sentence || !sentence.includes("___") || !answers) return null;
  const audioText = boundedString(raw.audioText, 800, "");
  const item = { ...base, sentence, answers };
  if (audioText) item.audioText = audioText;
  return item;
}

function sanitizeCustomExercises(raw, trackId) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  const seenIds = new Set();
  for (const entry of raw) {
    if (result.length >= MAX_CUSTOM_EXERCISES) break;
    const clean = sanitizeCustomExercise(entry, trackId);
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    result.push(clean);
  }
  return result;
}

function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  for (const entry of raw) {
    if (!isPlainObject(entry) || !isDateKey(entry.date)) continue;
    const exercises = boundedInt(entry.exercises, 0, 200, 0);
    result.push({
      date: entry.date,
      durationSec: boundedInt(entry.durationSec, 0, 3600, 0),
      exercises,
      correct: Math.min(boundedInt(entry.correct, 0, 200, 0), exercises),
      mode: HISTORY_MODES.has(entry.mode) ? entry.mode : "session"
    });
  }
  return result.slice(-MAX_HISTORY);
}

/**
 * Assainit une entrée d'erreur (réponse incorrecte enregistrée pour révision).
 * Ne stocke jamais de clé API ni de données sensibles.
 */
function sanitizeError(raw) {
  if (!isPlainObject(raw)) return null;
  const trackId =
    raw.trackId === "en" || raw.trackId === "pt" ? raw.trackId : null;
  if (!trackId) return null;
  const type = EXERCISE_TYPES.has(raw.type) ? raw.type : "reading";
  const label = boundedString(raw.label, 200, "");
  if (!label) return null;
  const userAnswer =
    typeof raw.userAnswer === "string"
      ? boundedString(raw.userAnswer, 500)
      : typeof raw.userAnswer === "number"
        ? String(raw.userAnswer)
        : "";
  const correctAnswer = boundedString(raw.correctAnswer, 500, "");
  const correction = boundedString(raw.correction, 1000, "");
  const theme = boundedString(raw.theme, 60, "");
  const gapCategory =
    typeof raw.gapCategory === "string" && SLUG_RE.test(raw.gapCategory)
      ? raw.gapCategory
      : "autre";
  const occurredAt = boundedTimestamp(raw.occurredAt);
  if (!occurredAt) return null;
  return {
    id: isSafeId(raw.id) ? raw.id : `err:${occurredAt}`,
    trackId,
    type,
    label,
    userAnswer,
    correctAnswer,
    correction,
    theme,
    gapCategory,
    itemId: isSafeId(raw.itemId) ? raw.itemId : "",
    occurredAt,
    reviewed: raw.reviewed === true,
    reviewCount: boundedInt(raw.reviewCount, 0, 100000, 0)
  };
}

function sanitizeErrors(raw, trackId) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  const seenIds = new Set();
  for (const entry of raw) {
    if (result.length >= MAX_ERRORS) break;
    const clean = sanitizeError(entry);
    if (!clean || clean.trackId !== trackId) continue;
    if (seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    result.push(clean);
  }
  return result.sort((a, b) => b.occurredAt - a.occurredAt);
}

function sanitizeStats(raw) {
  const stats = {
    streak: { current: 0, best: 0, lastDate: null },
    totalExercises: 0,
    totalCorrect: 0
  };
  if (!isPlainObject(raw)) return stats;

  const streakRaw = isPlainObject(raw.streak) ? raw.streak : {};
  const current = boundedInt(streakRaw.current, 0, 100000, 0);
  const best = Math.max(boundedInt(streakRaw.best, 0, 100000, 0), current);
  const lastDate = isDateKey(streakRaw.lastDate) ? streakRaw.lastDate : null;
  const totalExercises = boundedInt(raw.totalExercises, 0, 10000000, 0);
  const totalCorrect = Math.min(
    boundedInt(raw.totalCorrect, 0, 10000000, 0),
    totalExercises
  );

  return {
    streak: { current, best, lastDate },
    totalExercises,
    totalCorrect
  };
}

function sanitizeTrackProgress(raw, trackId) {
  const base = createDefaultTrackProgress();
  if (!isPlainObject(raw)) return base;
  return {
    onboarding: sanitizeOnboarding(raw.onboarding),
    srs: sanitizeSrs(raw.srs),
    gaps: sanitizeGaps(raw.gaps),
    customExercises: sanitizeCustomExercises(raw.customExercises, trackId),
    history: sanitizeHistory(raw.history),
    errors: sanitizeErrors(raw.errors, trackId),
    seenSentences: Array.isArray(raw.seenSentences)
      ? raw.seenSentences.filter((s) => typeof s === "string" && s.trim()).slice(0, 30)
      : [],
    stats: sanitizeStats(raw.stats)
  };
}

/** Reconstruit une progression valide à partir de données potentiellement douteuses. */
export function sanitizeProgress(raw) {
  const base = createDefaultProgress();
  if (!isPlainObject(raw)) return base;

  if (raw.activeTrack === "en" || raw.activeTrack === "pt") {
    base.activeTrack = raw.activeTrack;
  }

  if (isPlainObject(raw.tracks)) {
    for (const trackId of TRACK_IDS) {
      base.tracks[trackId] = sanitizeTrackProgress(raw.tracks[trackId], trackId);
    }
  }
  return base;
}

/* --------------------------------------------------------------------------
   Assainissement des réglages
   -------------------------------------------------------------------------- */

function normalizeBaseUrl(value, fallback = DEFAULT_BASE_URL) {
  const text = boundedString(value, 300);
  if (!text) return fallback;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" && url.protocol !== "http:") return fallback;
    const isLocal =
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname === "[::1]";
    // HTTP accepté uniquement pour un serveur local (ex. API compatible locale).
    if (url.protocol === "http:" && !isLocal) return fallback;
    url.hash = "";
    url.search = "";
    const normalized = url.toString().replace(/\/+$/, "");
    return normalized.slice(0, 300) || fallback;
  } catch {
    return fallback;
  }
}

function sanitizeSettings(raw) {
  const base = createDefaultSettings();
  if (!isPlainObject(raw)) return base;

  if (isPlainObject(raw.api)) {
    base.api.baseUrl = normalizeBaseUrl(raw.api.baseUrl, DEFAULT_BASE_URL);
    base.api.model = boundedString(raw.api.model, 160, "") || DEFAULT_MODEL;
    if (base.api.model === LEGACY_DEFAULT_MODEL) {
      base.api.model = DEFAULT_MODEL;
    }
    base.api.apiKey = boundedString(raw.api.apiKey, 512, "");
  }
  if (isPlainObject(raw.fallbackApi)) {
    base.fallbackApi.baseUrl = normalizeBaseUrl(
      raw.fallbackApi.baseUrl,
      DEFAULT_FALLBACK_BASE_URL
    );
    base.fallbackApi.model =
      boundedString(raw.fallbackApi.model, 160, "") || DEFAULT_FALLBACK_MODEL;
    base.fallbackApi.apiKey = boundedString(raw.fallbackApi.apiKey, 512, "");
  }
  if (isPlainObject(raw.prefs) && typeof raw.prefs.voiceEnabled === "boolean") {
    base.prefs.voiceEnabled = raw.prefs.voiceEnabled;
  }
  if (isPlainObject(raw.prefs) && typeof raw.prefs.ttsRate === "number") {
    const rate = raw.prefs.ttsRate;
    if ([0.75, 1.0, 1.25].includes(rate)) base.prefs.ttsRate = rate;
  }
  if (isPlainObject(raw.prefs) && Array.isArray(raw.prefs.sessionThemes)) {
    base.prefs.sessionThemes = raw.prefs.sessionThemes.filter(
      (t) => typeof t === "string" && t.length > 0
    );
  }
  return base;
}

/* --------------------------------------------------------------------------
   API publique — progression
   -------------------------------------------------------------------------- */

/** Charge la progression depuis localStorage (ou renvoie une progression vierge). */
export function loadProgress() {
  const parsed = readJson(KEYS.progress);
  if (!parsed) return createDefaultProgress();
  return sanitizeProgress(parsed);
}

/** Enregistre la progression assainie. Retourne true si persistée dans localStorage. */
export function saveProgress(progress) {
  const clean = sanitizeProgress(progress);
  return writeJson(KEYS.progress, clean);
}

/** Réinitialise toute la progression (les réglages et la clé API sont conservés). */

/**
 * Lit la progression courante depuis localStorage (helper interne).
 */
function getTrackProgressFromStorage(trackId) {
  const parsed = readJson(KEYS.progress);
  if (!parsed || !isPlainObject(parsed.tracks)) return null;
  const track = parsed.tracks[trackId];
  return isPlainObject(track) ? track : null;
}

/**
 * Ajoute une entrée d'erreur au parcours cible (dédoublonnage par id).
 * Retourne l'entrée créée ou mise à jour, ou null si invalide.
 */
export function addError(trackId, options = {}) {
  const trackProgress = getTrackProgressFromStorage(trackId);
  if (!trackProgress) return null;
  const {
    label,
    type = "reading",
    userAnswer = "",
    correctAnswer = "",
    correction = "",
    theme = "",
    gapCategory = "autre",
    itemId = "",
    occurredAt = Date.now(),
    source = "session",
    originalItem = null
  } = options;
  if (!trackId || !label) return null;

  if (!Array.isArray(trackProgress.errors)) trackProgress.errors = [];
  const cleanCategory =
    typeof gapCategory === "string" && SLUG_RE.test(gapCategory)
      ? gapCategory
      : "autre";
  const existing = trackProgress.errors.find(
    (err) => err && err.itemId === itemId && err.occurredAt === occurredAt
  );
  if (existing) {
    existing.reviewCount = Math.min(100000, (Number(existing.reviewCount) || 0) + 1);
    existing.lastSeenAt = occurredAt;
    return existing;
  }

  const entry = {
    id: `err:${occurredAt}`,
    trackId,
    type,
    label: boundedString(label, 200),
    userAnswer: typeof userAnswer === "string" ? boundedString(userAnswer, 500) : String(userAnswer || ""),
    correctAnswer: boundedString(correctAnswer, 500),
    correction: boundedString(correction, 1000),
    theme: boundedString(theme, 60),
    gapCategory: cleanCategory,
    itemId,
    occurredAt: boundedTimestamp(occurredAt),
    reviewed: false,
    reviewCount: 0,
    originalItem
  };
  trackProgress.errors.push(entry);
  if (trackProgress.errors.length > MAX_ERRORS) {
    trackProgress.errors.splice(0, trackProgress.errors.length - MAX_ERRORS);
  }
  return entry;
}

/**
 * Retourne les erreurs non révisées les plus récentes d'un parcours.
 */
export function getRecentErrors(trackId, limit = 10) {
  const trackProgress = getTrackProgressFromStorage(trackId);
  if (!trackProgress || !Array.isArray(trackProgress.errors)) return [];
  return [...trackProgress.errors]
    .sort((a, b) => b.occurredAt - a.occurredAt)
    .slice(0, Math.max(0, limit));
}

/**
 * Efface toutes les erreurs d'un parcours.
 */
export function clearErrors(trackId) {
  const trackProgress = getTrackProgressFromStorage(trackId);
  if (!trackProgress) return false;
  trackProgress.errors = [];
  return writeJson(KEYS.progress, loadProgress());
}

/**
 * Retourne les dernières phrases/questions déjà posées (pour éviter les répétitions).
 * Stocké dans trackProgress.seenSentences (max 30 entrées).
 */
export function getSeenSentences(trackId) {
  const trackProgress = getTrackProgressFromStorage(trackId);
  if (!trackProgress || !Array.isArray(trackProgress.seenSentences)) return [];
  return [...trackProgress.seenSentences];
}

/**
 * Enregistre une phrase/question déjà posée (max 30, FIFO).
 */
export function addSeenSentence(trackId, sentence) {
  const progress = loadProgress();
  const trackProgress = progress?.tracks?.[trackId];
  if (!trackProgress) return false;
  if (!Array.isArray(trackProgress.seenSentences)) trackProgress.seenSentences = [];
  const s = String(sentence).trim();
  if (!s) return false;
  trackProgress.seenSentences = [s, ...trackProgress.seenSentences].filter(
    (v, i, arr) => arr.indexOf(v) === i
  ).slice(0, 30);
  return writeJson(KEYS.progress, progress);
}

/**
 * Vide l'historique des phrases vues d'un parcours.
 */
export function clearSeenSentences(trackId) {
  const progress = loadProgress();
  const trackProgress = progress?.tracks?.[trackId];
  if (!trackProgress) return false;
  trackProgress.seenSentences = [];
  return writeJson(KEYS.progress, progress);
}

export function resetProgress() {
  const fresh = createDefaultProgress();
  writeJson(KEYS.progress, fresh);
  return fresh;
}

/* --------------------------------------------------------------------------
   API publique — réglages (dont la clé API, jamais exportée)
   -------------------------------------------------------------------------- */

/** Lit les réglages assainis (clé API vide par défaut). */
export function getSettings() {
  const parsed = readJson(KEYS.settings);
  return sanitizeSettings(parsed);
}

/**
 * Met à jour partiellement les réglages.
 * Exemple : saveSettings({ api: { apiKey: "..." } }) conserve baseUrl et model.
 */
export function saveSettings(patch = {}) {
  const current = getSettings();
  const merged = {
    api: { ...current.api },
    fallbackApi: { ...current.fallbackApi },
    prefs: { ...current.prefs }
  };

  if (isPlainObject(patch.api)) {
    if ("baseUrl" in patch.api) merged.api.baseUrl = patch.api.baseUrl;
    if ("model" in patch.api) merged.api.model = patch.api.model;
    if ("apiKey" in patch.api) merged.api.apiKey = patch.api.apiKey;
  }
  if (isPlainObject(patch.fallbackApi)) {
    if ("baseUrl" in patch.fallbackApi) {
      merged.fallbackApi.baseUrl = patch.fallbackApi.baseUrl;
    }
    if ("model" in patch.fallbackApi) merged.fallbackApi.model = patch.fallbackApi.model;
    if ("apiKey" in patch.fallbackApi) {
      merged.fallbackApi.apiKey = patch.fallbackApi.apiKey;
    }
  }
  if (isPlainObject(patch.prefs) && "voiceEnabled" in patch.prefs) {
    merged.prefs.voiceEnabled = patch.prefs.voiceEnabled === true;
  }
  if (isPlainObject(patch.prefs) && "ttsRate" in patch.prefs) {
    const rate = patch.prefs.ttsRate;
    if ([0.75, 1.0, 1.25].includes(rate)) merged.prefs.ttsRate = rate;
  }
  if (isPlainObject(patch.prefs) && "sessionThemes" in patch.prefs) {
    merged.prefs.sessionThemes = Array.isArray(patch.prefs.sessionThemes)
      ? patch.prefs.sessionThemes.filter((t) => typeof t === "string" && t.length > 0)
      : [];
  }

  const clean = sanitizeSettings(merged);
  writeJson(KEYS.settings, clean);
  return clean;
}

/* --------------------------------------------------------------------------
   Export / import de la progression (sans clé API)
   -------------------------------------------------------------------------- */

/** Construit l'objet d'export portable. Ne contient JAMAIS les réglages ni la clé API. */
export function buildExport(progress = loadProgress()) {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    progress: sanitizeProgress(progress)
  };
}

/** Version sérialisée (JSON indenté) prête à être téléchargée par app.js. */
export function buildExportString(progress = loadProgress()) {
  return JSON.stringify(buildExport(progress), null, 2);
}

/**
 * Valide un import (texte JSON ou objet déjà parsé).
 * Retourne { ok: true, progress } ou { ok: false, error: "message en français" }.
 */
export function validateImport(input) {
  let payload = input;
  if (typeof input === "string") {
    try {
      payload = JSON.parse(input);
    } catch {
      return { ok: false, error: "Fichier JSON illisible ou corrompu." };
    }
  }

  if (!isPlainObject(payload)) {
    return { ok: false, error: "Ce fichier ne correspond pas à une sauvegarde Coach Langues IA." };
  }
  if (payload.format !== EXPORT_FORMAT) {
    return { ok: false, error: "Ce fichier ne correspond pas à une sauvegarde Coach Langues IA." };
  }
  if (payload.version !== EXPORT_VERSION) {
    return {
      ok: false,
      error: "Version de sauvegarde non prise en charge par cette application."
    };
  }
  if (!isPlainObject(payload.progress) || !isPlainObject(payload.progress.tracks)) {
    return { ok: false, error: "Sauvegarde incomplète : données de progression manquantes." };
  }

  return { ok: true, progress: sanitizeProgress(payload.progress) };
}

/**
 * Valide puis remplace la progression courante par une sauvegarde importée.
 * L'appelant doit avoir demandé confirmation à l'utilisateur avant d'appeler cette fonction.
 */
export function importProgress(input) {
  const result = validateImport(input);
  if (!result.ok) return result;
  const saved = writeJson(KEYS.progress, result.progress);
  return { ok: true, progress: result.progress, saved };
}