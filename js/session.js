/**
 * session.js — Moteur pédagogique pur de Coach Langues IA.
 *
 * Responsabilités (aucun DOM, aucun localStorage, aucun appel réseau) :
 * - scoring du diagnostic d'onboarding (8 questions → niveaux lecture / écriture) ;
 * - normalisation et vérification des réponses (QCM, remise en ordre, texte à trous) ;
 * - répétition espacée (SRS à 4 niveaux) avec compteur de blocages (> 3 échecs) ;
 * - construction d'une file de session équilibrée (SRS dû, blocages, lacunes, i+1) ;
 * - suivi des lacunes, de la série quotidienne (streak) et de l'historique ;
 * - génération locale de secours de 5 exercices ciblés sur les lacunes.
 */

import {
  TRACKS,
  CEFR_ORDER,
  getTrack,
  getOnboarding,
  getBank,
  getWritingPrompts,
  getCefrIndex,
  findPtPtMarkers
} from "./data.js";
import { isApiConfigured } from "./api.js";

/* --------------------------------------------------------------------------
   Constantes SRS et libellés d'interface
   -------------------------------------------------------------------------- */

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Intervalles indicatifs par niveau SRS : 10 min, 1 jour, 3 jours, 7 jours. */
export const SRS_INTERVALS_MS = [
  10 * MINUTE_MS,
  1 * DAY_MS,
  3 * DAY_MS,
  7 * DAY_MS
];

export const SRS_MAX_LEVEL = 3;
export const BLOCKING_THRESHOLD = 3; // strictement plus de 3 échecs → point de blocage

/** Les 4 boutons d'auto-évaluation affichés après chaque exercice. */
export const RATING_OPTIONS = [
  { id: "again", label: "À revoir", hint: "Je ne savais pas" },
  { id: "hard", label: "Difficile", hint: "J'ai eu du mal" },
  { id: "good", label: "Correct", hint: "Je savais" },
  { id: "easy", label: "Facile", hint: "C'était évident" }
];

const RATING_IDS = new Set(RATING_OPTIONS.map((option) => option.id));
const SESSION_TYPES = ["reading", "order", "cloze", "free"];
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/* --------------------------------------------------------------------------
   Normalisation et évaluation des réponses
   -------------------------------------------------------------------------- */

/**
 * Normalise une réponse écrite : minuscules, espaces harmonisés, apostrophes
 * typographiques converties, ponctuation finale retirée (les accents restent).
 */
export function normalizeAnswer(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFC")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?;:]+$/g, "")
    .trim();
}

/** Vrai si la réponse fait partie des réponses acceptées (comparaison normalisée). */
export function isAnswerAccepted(answer, acceptedAnswers) {
  if (!Array.isArray(acceptedAnswers) || acceptedAnswers.length === 0) return false;
  const normalized = normalizeAnswer(answer);
  if (!normalized) return false;
  return acceptedAnswers.some((candidate) => normalizeAnswer(candidate) === normalized);
}

function isReadingChoiceCorrect(question, answer) {
  const options = Array.isArray(question.options) ? question.options : [];
  if (typeof answer === "number" && Number.isInteger(answer)) {
    return answer === question.correctIndex;
  }
  if (typeof answer === "string") {
    const correctOption = options[question.correctIndex];
    if (typeof correctOption !== "string") return false;
    return normalizeAnswer(answer) === normalizeAnswer(correctOption);
  }
  return false;
}

/** Vérifie une remise en ordre : le tableau de mots doit correspondre exactement. */
export function isOrderCorrect(item, orderedTokens) {
  if (!Array.isArray(orderedTokens) || !Array.isArray(item.tokens)) return false;
  if (orderedTokens.length !== item.tokens.length) return false;
  const norm = (t) =>
    String(t)
      .replace(/\s+([,.!?])/g, "$1")
      .replace(/[.!?]+$/, "")
      .trim();
  return item.tokens.every((token, index) => norm(orderedTokens[index]) === norm(token));
}

/** Retourne la réponse attendue pour affichage (pour reading/order/cloze). */
export function exerciseCorrectAnswer(item) {
  if (!item) return "";
  if (item.type === "reading") {
    const options = Array.isArray(item.options) ? item.options : [];
    return options[item.correctIndex] || "";
  }
  if (item.type === "order") {
    // Priorité à audioText qui contient la phrase correcte complète,
    // sinon fallback sur tokens (au cas où l'IA les aurait mélangés)
    if (typeof item.audioText === "string" && item.audioText.trim()) {
      return item.audioText.trim();
    }
    return Array.isArray(item.tokens) ? item.tokens.join(" ") : "";
  }
  if (item.type === "cloze") {
    return Array.isArray(item.answers) ? item.answers[0] : "";
  }
  return "";
}

/** Évalue n'importe quel exercice local (banque ou exercice IA validé). */
export function isItemCorrect(item, answer) {
  if (!item || typeof item !== "object") return false;
  if (item.type === "reading") return isReadingChoiceCorrect(item, answer);
  if (item.type === "order") return isOrderCorrect(item, answer);
  if (item.type === "cloze") return isAnswerAccepted(answer, item.answers);
  return false;
}

/** Évalue une question du diagnostic d'onboarding. */
export function isOnboardingAnswerCorrect(question, answer) {
  if (!question || typeof question !== "object") return false;
  if (question.dimension === "writing" || question.format === "mcq") {
    return isReadingChoiceCorrect(question, answer);
  }
  return isAnswerAccepted(answer, question.answers);
}

/* --------------------------------------------------------------------------
   Scoring du diagnostic → niveaux CECRL lecture / écriture
   -------------------------------------------------------------------------- */

/** Convertit un pourcentage de réussite (0-100) en niveau CECRL selon le parcours. */
export function resolveCefr(trackId, percent) {
  const track = getTrack(trackId) || TRACKS.en;
  const safePercent = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  let cefr = track.levelScale[0]?.cefr || "A1";
  for (const step of track.levelScale) {
    if (safePercent >= step.minPercent) cefr = step.cefr;
  }
  return cefr;
}

function readAnswer(answers, question, index) {
  if (Array.isArray(answers)) return answers[index];
  if (answers && typeof answers === "object") return answers[question.id];
  return undefined;
}

/**
 * Calcule les profils de départ à partir des réponses du diagnostic.
 * `answers` peut être un objet { [questionId]: réponse } ou un tableau ordonné.
 * Retourne { reading: { cefr, score }, writing: { cefr, score }, details }.
 */
export function scoreOnboarding(trackId, answers, options = {}) {
  const questions = getOnboarding(trackId);
  const counts = {
    reading: { correct: 0, total: 0 },
    writing: { correct: 0, total: 0 }
  };
  // Réponses libres validées en contexte par le Coach IA (optionnel).
  const aiAccepted =
    options && typeof options === "object" && options.aiAccepted &&
    typeof options.aiAccepted === "object"
      ? options.aiAccepted
      : {};

  questions.forEach((question, index) => {
    const dimension = question.dimension === "writing" ? "writing" : "reading";
    counts[dimension].total += 1;
    const answer = readAnswer(answers, question, index);
    const acceptedByAi = question && aiAccepted[question.id] === true;
    if (acceptedByAi || isOnboardingAnswerCorrect(question, answer)) {
      counts[dimension].correct += 1;
    }
  });

  const percent = (dimension) => {
    const { correct, total } = counts[dimension];
    return total > 0 ? Math.round((correct / total) * 100) : 0;
  };

  const readingScore = percent("reading");
  const writingScore = percent("writing");

  return {
    reading: { cefr: resolveCefr(trackId, readingScore), score: readingScore },
    writing: { cefr: resolveCefr(trackId, writingScore), score: writingScore },
    details: counts
  };
}

/* --------------------------------------------------------------------------
   Accès à la banque d'exercices d'un parcours (banque + exercices IA)
   -------------------------------------------------------------------------- */

/** Tous les exercices du parcours actif, filtrés strictement par langue. */
export function getAllItems(trackId, trackProgress = null) {
  const bank = getBank(trackId);
  const custom = Array.isArray(trackProgress?.customExercises)
    ? trackProgress.customExercises
    : [];
  const seen = new Set();
  const result = [];

  for (const item of [...bank, ...custom]) {
    if (!item || item.lang !== trackId) continue;
    if (!SESSION_TYPES.includes(item.type)) continue;
    if (typeof item.id !== "string" || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/** Retrouve un exercice par identifiant dans le parcours. */
export function findItem(trackId, trackProgress, itemId) {
  return getAllItems(trackId, trackProgress).find((item) => item.id === itemId) || null;
}

/* --------------------------------------------------------------------------
   SRS à 4 niveaux et points de blocage
   -------------------------------------------------------------------------- */

export function isBlockingEntry(entry) {
  return Boolean(entry) && Number(entry.failCount || 0) > BLOCKING_THRESHOLD;
}

export function isBlockingItem(trackProgress, itemId) {
  return isBlockingEntry(trackProgress?.srs?.[itemId]);
}

function ensureSrs(trackProgress) {
  if (!trackProgress.srs || typeof trackProgress.srs !== "object") {
    trackProgress.srs = {};
  }
  return trackProgress.srs;
}

/**
 * Applique une auto-évaluation après un exercice et met à jour l'entrée SRS.
 * - `failCount` s'incrémente uniquement quand la réponse est fausse (`correct === false`).
 * - « À revoir » remet le niveau à 0 sans incrémenter `failCount`.
 * - Point de blocage = `failCount > 3` (calculé, jamais stocké).
 * Retourne l'entrée SRS mise à jour.
 */
export function applyRating(trackProgress, itemId, options = {}) {
  const { rating = "good", correct = true, now = Date.now() } = options;
  const srs = ensureSrs(trackProgress);
  const previous = srs[itemId] || {
    level: 0,
    dueAt: 0,
    failCount: 0,
    lastRating: null,
    lastSeenAt: 0
  };

  const safeRating = RATING_IDS.has(rating) ? rating : "good";
  const previousLevel = Math.min(
    SRS_MAX_LEVEL,
    Math.max(0, Math.trunc(Number(previous.level) || 0))
  );

  let nextLevel;
  let dueAt;

  if (safeRating === "again") {
    nextLevel = 0;
    dueAt = now + SRS_INTERVALS_MS[0];
  } else if (safeRating === "hard") {
    nextLevel = Math.max(1, previousLevel);
    dueAt = now + SRS_INTERVALS_MS[1];
  } else if (safeRating === "easy") {
    nextLevel = Math.min(SRS_MAX_LEVEL, previousLevel + 2);
    dueAt = now + SRS_INTERVALS_MS[nextLevel];
  } else {
    nextLevel = Math.min(SRS_MAX_LEVEL, previousLevel + 1);
    dueAt = now + SRS_INTERVALS_MS[nextLevel];
  }

  const failCount =
    Math.max(0, Math.trunc(Number(previous.failCount) || 0)) +
    (correct === false ? 1 : 0);

  const entry = {
    level: nextLevel,
    dueAt,
    failCount,
    lastRating: safeRating,
    lastSeenAt: now
  };
  srs[itemId] = entry;
  return entry;
}

/** Compte les exercices maîtrisés (niveau SRS 3). */
export function countMasteredItems(trackProgress) {
  const srs = trackProgress?.srs || {};
  return Object.values(srs).filter((entry) => entry && entry.level >= SRS_MAX_LEVEL).length;
}

/** Liste des points de blocage (échecs > 3), les plus critiques d'abord. */
export function getBlockingItems(trackProgress, limit = 5) {
  const srs = trackProgress?.srs || {};
  return Object.entries(srs)
    .filter(([, entry]) => isBlockingEntry(entry))
    .map(([itemId, entry]) => ({
      itemId,
      failCount: entry.failCount,
      level: entry.level,
      dueAt: entry.dueAt
    }))
    .sort((a, b) => b.failCount - a.failCount || a.dueAt - b.dueAt)
    .slice(0, Math.max(0, limit));
}

/* --------------------------------------------------------------------------
   Lacunes (points faibles) et points forts
   -------------------------------------------------------------------------- */

function slugify(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "lacune";
}

function normalizeCategory(category) {
  if (typeof category !== "string") return "autre";
  const slug = category.trim().toLowerCase();
  return /^[a-z0-9-]{1,40}$/.test(slug) ? slug : "autre";
}

/**
 * Ajoute ou incrémente une lacune (dédoublonnage par catégorie + libellé).
 * Retourne la lacune créée ou mise à jour.
 */
export function addGap(trackProgress, options = {}) {
  const { category = "autre", label, source = "ai", now = Date.now() } = options;
  if (!trackProgress || typeof label !== "string") return null;
  const cleanLabel = label.trim().slice(0, 120);
  if (!cleanLabel) return null;

  if (!Array.isArray(trackProgress.gaps)) trackProgress.gaps = [];
  const cleanCategory = normalizeCategory(category);
  const normalizedLabel = normalizeAnswer(cleanLabel);
  const cleanSource = source === "ai" ? "ai" : "session";

  const existing = trackProgress.gaps.find(
    (gap) =>
      gap &&
      gap.category === cleanCategory &&
      normalizeAnswer(gap.label) === normalizedLabel
  );
  if (existing) {
    existing.count = Math.min(100000, (Number(existing.count) || 0) + 1);
    existing.lastSeenAt = now;
    if (cleanSource === "ai") existing.source = "ai";
    return existing;
  }

  const baseId = `gap:${cleanCategory}:${slugify(cleanLabel)}`.slice(0, 64);
  let id = baseId;
  let suffix = 2;
  while (trackProgress.gaps.some((gap) => gap && gap.id === id)) {
    id = `${baseId.slice(0, 60)}:${suffix}`;
    suffix += 1;
  }

  const gap = {
    id,
    category: cleanCategory,
    label: cleanLabel,
    count: 1,
    lastSeenAt: now,
    source: cleanSource
  };
  trackProgress.gaps.push(gap);
  if (trackProgress.gaps.length > 200) {
    trackProgress.gaps.splice(0, trackProgress.gaps.length - 200);
  }
  return gap;
}

/** Retourne les lacunes triées par fréquence décroissante (sans muter la source). */
export function getTopGaps(trackProgress, limit = 5) {
  const gaps = Array.isArray(trackProgress?.gaps) ? [...trackProgress.gaps] : [];
  return gaps
    .filter((gap) => gap && typeof gap.label === "string")
    .sort(
      (a, b) =>
        (Number(b.count) || 0) - (Number(a.count) || 0) ||
        (Number(b.lastSeenAt) || 0) - (Number(a.lastSeenAt) || 0)
    )
    .slice(0, Math.max(0, limit));
}

/** Points forts synthétiques pour le tableau de bord. */
export function getStrengths(trackProgress) {
  const strengths = [];
  const onboarding = trackProgress?.onboarding;

  if (onboarding?.reading?.cefr) {
    strengths.push({
      id: "reading",
      label: "Compréhension écrite",
      detail: onboarding.reading.cefr
    });
  }
  if (onboarding?.writing?.cefr) {
    strengths.push({
      id: "writing",
      label: "Expression écrite",
      detail: onboarding.writing.cefr
    });
  }

  const mastered = countMasteredItems(trackProgress);
  if (mastered > 0) {
    strengths.push({
      id: "mastered",
      label: "Exercices maîtrisés",
      detail: String(mastered)
    });
  }

  const srs = trackProgress?.srs || {};
  const solid = Object.values(srs).filter(
    (entry) => entry && entry.level >= 2 && !isBlockingEntry(entry)
  ).length;
  if (solid > 0 && mastered === 0) {
    strengths.push({
      id: "solid",
      label: "Exercices en bonne voie",
      detail: String(solid)
    });
  }

  return strengths;
}

/* --------------------------------------------------------------------------
   Série quotidienne (streak) et historique
   -------------------------------------------------------------------------- */

/** Clé de date locale au format YYYY-MM-DD (fuseau horaire de l'appareil). */
export function toDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getFullYear();
  const month = String(safe.getMonth() + 1).padStart(2, "0");
  const day = String(safe.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(dateKey) {
  if (typeof dateKey !== "string" || !DATE_KEY_RE.test(dateKey)) return null;
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function isPreviousDay(previousKey, currentKey) {
  const previous = parseDateKey(previousKey);
  const current = parseDateKey(currentKey);
  if (!previous || !current) return false;
  previous.setDate(previous.getDate() + 1);
  return toDateKey(previous) === toDateKey(current);
}

function clampInt(value, min, max, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * Enregistre une session terminée : totaux, historique (30 max) et streak.
 * La série n'avance qu'une fois par jour calendaire local.
 * Retourne l'entrée d'historique créée.
 */
export function recordSession(trackProgress, session = {}) {
  const {
    durationSec = 0,
    exercises = 0,
    correct = 0,
    mode = "session",
    dateKey = null,
    now = Date.now()
  } = session;

  const safeExercises = clampInt(exercises, 0, 200, 0);
  const safeCorrect = Math.min(clampInt(correct, 0, 200, 0), safeExercises);
  const safeDuration = clampInt(durationSec, 0, 3600, 0);
  const safeMode = mode === "writing" ? "writing" : "session";
  const safeDate =
    typeof dateKey === "string" && DATE_KEY_RE.test(dateKey)
      ? dateKey
      : toDateKey(new Date(now));

  if (!trackProgress.stats || typeof trackProgress.stats !== "object") {
    trackProgress.stats = {
      streak: { current: 0, best: 0, lastDate: null },
      totalExercises: 0,
      totalCorrect: 0
    };
  }
  const stats = trackProgress.stats;
  stats.totalExercises = Math.max(0, Number(stats.totalExercises) || 0) + safeExercises;
  stats.totalCorrect = Math.max(0, Number(stats.totalCorrect) || 0) + safeCorrect;

  if (!stats.streak || typeof stats.streak !== "object") {
    stats.streak = { current: 0, best: 0, lastDate: null };
  }
  const streak = stats.streak;

  if (safeExercises > 0) {
    const current = Math.max(0, Number(streak.current) || 0);
    const best = Math.max(0, Number(streak.best) || 0);
    const lastDate = typeof streak.lastDate === "string" ? streak.lastDate : null;

    if (lastDate !== safeDate) {
      if (lastDate && isPreviousDay(lastDate, safeDate)) {
        streak.current = current + 1;
      } else {
        streak.current = 1;
      }
      streak.lastDate = safeDate;
    }
    streak.best = Math.max(best, streak.current);
  }

  if (!Array.isArray(trackProgress.history)) trackProgress.history = [];
  const entry = {
    date: safeDate,
    durationSec: safeDuration,
    exercises: safeExercises,
    correct: safeCorrect,
    mode: safeMode
  };
  trackProgress.history.push(entry);
  if (trackProgress.history.length > 30) {
    trackProgress.history.splice(0, trackProgress.history.length - 30);
  }
  return entry;
}

/* --------------------------------------------------------------------------
   Sélection des exercices : file de session (SRS + lacunes + i+1)
   -------------------------------------------------------------------------- */

function getTargetCefr(trackId, trackProgress, itemType) {
  const track = getTrack(trackId) || TRACKS.en;
  const onboarding = trackProgress?.onboarding;
  if (itemType === "reading") {
    return onboarding?.reading?.cefr || track.startCefr || "A1";
  }
  return onboarding?.writing?.cefr || track.startCefr || "A1";
}

function getTargetIndex(trackId, trackProgress, itemType) {
  return getCefrIndex(getTargetCefr(trackId, trackProgress, itemType));
}

function getGapWeightMap(trackProgress) {
  const map = new Map();
  for (const gap of trackProgress?.gaps || []) {
    if (!gap || typeof gap.category !== "string") continue;
    const count = Math.max(0, Number(gap.count) || 0);
    if (count > 0) map.set(gap.category, Math.max(map.get(gap.category) || 0, count));
  }
  return map;
}

/** Score de calibration : privilégie le niveau cible puis i+1, pénalise l'écart. */
function calibrationScore(item, targetIndex, gapMap) {
  const index = getCefrIndex(item.cefr);
  const diff = index - targetIndex;
  let levelPenalty;
  if (diff === 0) levelPenalty = 0;
  else if (diff === 1) levelPenalty = 1; // i+1 : léger défi
  else if (diff === -1) levelPenalty = 2;
  else levelPenalty = 4 + Math.abs(diff);
  const gapBonus = gapMap.has(item.gapCategory) ? -1 : 0;
  return levelPenalty + gapBonus;
}

function candidatesByType(pool, type, context) {
  const { trackId, trackProgress, now, gapMap, selectedIds } = context;
  const targetIndex = getTargetIndex(trackId, trackProgress, type);
  const srs = trackProgress?.srs || {};

  return pool
    .filter((item) => item.type === type && !selectedIds.has(item.id))
    .map((item) => {
      const entry = srs[item.id];
      const isNew = !entry;
      const isDue = Boolean(entry) && Number(entry.dueAt || 0) <= now;
      // Un item déjà vu et non échu n'est proposé qu'en dernier recours.
      const futurePenalty = isNew || isDue ? 0 : 10;
      const score = futurePenalty + calibrationScore(item, targetIndex, gapMap);
      return { item, score };
    })
    .sort(
      (a, b) =>
        a.score - b.score ||
        String(a.item.id).localeCompare(String(b.item.id))
    )
    .map((entry) => entry.item);
}

/**
 * Construit la file d'une session express (longueur cible : 10 par défaut).
 * Priorités :
 * 1. points de blocage (failCount > 3) et exercices SRS échus ;
 * 2. exercices liés aux lacunes de l'utilisateur ;
 * 3. nouveautés calibrées au niveau courant et i+1, en alternant les types.
 * Optionnel : filtrer par thèmes sélectionnés (tableau d'IDs de thèmes).
 */
export function buildSessionQueue(trackId, trackProgress, options = {}) {
  const { now = Date.now(), size = 10, themes = null } = options;
  let pool = getAllItems(trackId, trackProgress);
  if (themes && Array.isArray(themes) && themes.length > 0) {
    const themeSet = new Set(themes);
    pool = pool.filter((item) => themeSet.has(item.theme));
  }
  if (pool.length === 0) return [];

  const requested = Number.isFinite(size) ? Math.trunc(size) : 10;
  const limit = Math.min(pool.length, Math.max(1, Math.min(30, requested)));
  const srs = trackProgress?.srs || {};
  const gapMap = getGapWeightMap(trackProgress);

  const selected = [];
  const selectedIds = new Set();
  const add = (item) => {
    if (!item || selectedIds.has(item.id) || selected.length >= limit) return false;
    selected.push(item);
    selectedIds.add(item.id);
    return true;
  };

  // --- 1. Priorité : blocages, échéances SRS, lacunes ---
  const priority = pool
    .filter((item) => {
      const entry = srs[item.id];
      return (
        isBlockingEntry(entry) ||
        (entry && Number(entry.dueAt || 0) <= now) ||
        (!entry && gapMap.has(item.gapCategory))
      );
    })
    .sort((a, b) => {
      const entryA = srs[a.id];
      const entryB = srs[b.id];

      const blockingDiff =
        Number(isBlockingEntry(entryB)) - Number(isBlockingEntry(entryA));
      if (blockingDiff !== 0) return blockingDiff;

      const dueA = Boolean(entryA) && Number(entryA.dueAt || 0) <= now ? 1 : 0;
      const dueB = Boolean(entryB) && Number(entryB.dueAt || 0) <= now ? 1 : 0;
      if (dueA !== dueB) return dueB - dueA;

      const gapA = gapMap.get(a.gapCategory) || 0;
      const gapB = gapMap.get(b.gapCategory) || 0;
      if (gapA !== gapB) return gapB - gapA;

      if (dueA && dueB) {
        return Number(entryA.dueAt || 0) - Number(entryB.dueAt || 0);
      }

      const targetA = getTargetIndex(trackId, trackProgress, a.type);
      const targetB = getTargetIndex(trackId, trackProgress, b.type);
      return (
        calibrationScore(a, targetA, gapMap) -
          calibrationScore(b, targetB, gapMap) ||
        String(a.id).localeCompare(String(b.id))
      );
    });

  // On plafonne la part « prioritaire » pour garder des nouveautés dans la session.
  const priorityCap = Math.min(limit, Math.ceil(limit * 0.6));
  for (const item of priority) {
    if (selected.length >= priorityCap) break;
    add(item);
  }

  // --- 2. Complément équilibré : tour de rôle lecture → ordre → trous ---
  const context = { trackId, trackProgress, now, gapMap, selectedIds };
  const perType = new Map(
    SESSION_TYPES.map((type) => [type, candidatesByType(pool, type, context)])
  );
  const cursors = new Map(SESSION_TYPES.map((type) => [type, 0]));

  while (selected.length < limit) {
    let progressed = false;
    for (const type of SESSION_TYPES) {
      if (selected.length >= limit) break;
      const list = perType.get(type);
      let cursor = cursors.get(type) || 0;
      while (cursor < list.length && selectedIds.has(list[cursor].id)) {
        cursor += 1;
      }
      if (cursor < list.length) {
        add(list[cursor]);
        cursor += 1;
        progressed = true;
      }
      cursors.set(type, cursor);
    }
    if (!progressed) break;
  }

  return selected;
}

/**
 * Repli local pour « Générer 5 exercices sur mes lacunes » :
 * sélectionne dans la banque les exercices liés aux lacunes, aux blocages et
 * aux échéances SRS, sinon les nouveautés les mieux calibrées.
 */
export function buildGapExercises(trackId, trackProgress, options = {}) {
  const { now = Date.now(), count = 5 } = options;
  const pool = getAllItems(trackId, trackProgress);
  if (pool.length === 0) return [];

  const requested = Number.isFinite(count) ? Math.trunc(count) : 5;
  const limit = Math.min(pool.length, Math.max(1, Math.min(20, requested)));
  const srs = trackProgress?.srs || {};
  const gapMap = getGapWeightMap(trackProgress);

  const scoreFor = (item) => {
    const entry = srs[item.id];
    let score = 0;
    if (isBlockingEntry(entry)) score -= 30;
    const gapCount = gapMap.get(item.gapCategory) || 0;
    score -= Math.min(gapCount, 10) * 5;
    if (entry && Number(entry.dueAt || 0) <= now) score -= 4;
    if (!entry) score -= 1;
    const targetIndex = getTargetIndex(trackId, trackProgress, item.type);
    score += calibrationScore(item, targetIndex, gapMap) * 0.5;
    return score;
  };

  return [...pool]
    .sort(
      (a, b) =>
        scoreFor(a) - scoreFor(b) || String(a.id).localeCompare(String(b.id))
    )
    .slice(0, limit);
}

/**
 * Synthétise le profil complet d'un parcours pour le Coach IA :
 * niveaux CECRL, top lacunes, points de blocage et dernières erreurs datées.
 * Aucune donnée sensible (clé API, réglages) n'est incluse.
 */
export function buildLearnerProfile(trackId, trackProgress) {
  const track = getTrack(trackId) || TRACKS.en;
  const onboarding = trackProgress?.onboarding;

  const levels = {
    reading: onboarding?.reading?.cefr || track.startCefr,
    writing: onboarding?.writing?.cefr || track.startCefr,
    readingScore: Number.isFinite(onboarding?.reading?.score)
      ? onboarding.reading.score
      : null,
    writingScore: Number.isFinite(onboarding?.writing?.score)
      ? onboarding.writing.score
      : null
  };

  const gaps = getTopGaps(trackProgress, 8).map((gap) => ({
    category: gap.category || "autre",
    label: gap.label,
    count: Math.max(1, Number(gap.count) || 1)
  }));

  const blocking = getBlockingItems(trackProgress, 6).map((entry) => {
    const item = findItem(trackId, trackProgress, entry.itemId);
    return {
      itemId: entry.itemId,
      failCount: entry.failCount,
      level: entry.level,
      type: item?.type || null,
      theme: item?.theme || null,
      cefr: item?.cefr || null,
      gapCategory: item?.gapCategory || null
    };
  });

  const recentErrors = (
    Array.isArray(trackProgress?.gaps) ? [...trackProgress.gaps] : []
  )
    .filter((gap) => gap && typeof gap.label === "string")
    .sort(
      (a, b) =>
        (Number(b.lastSeenAt) || 0) - (Number(a.lastSeenAt) || 0)
    )
    .slice(0, 6)
    .map((gap) => {
      const stamp = Number(gap.lastSeenAt) || 0;
      return {
        label: gap.label,
        category: gap.category || "autre",
        count: Math.max(1, Number(gap.count) || 1),
        date: stamp > 0 ? toDateKey(new Date(stamp)) : null
      };
    });

  return {
    track: trackId,
    level: levels.reading,
    levels,
    gaps,
    blocking,
    recentErrors
  };
}

/** Choisit 1 à 2 sujets de défi d'écriture adaptés au niveau et à un léger roulement. */
export function pickWritingPrompts(trackId, trackProgress, count = 2, options = {}) {
  const prompts = getWritingPrompts(trackId);
  if (prompts.length === 0) return [];

  const limit = Math.min(prompts.length, Math.max(1, Math.trunc(Number(count) || 2)));
  const targetIndex = getCefrIndex(
    trackProgress?.onboarding?.writing?.cefr ||
      getTrack(trackId)?.startCefr ||
      "A1"
  );
  const sorted = [...prompts].sort(
    (a, b) =>
      Math.abs(getCefrIndex(a.cefr) - targetIndex) -
        Math.abs(getCefrIndex(b.cefr) - targetIndex) ||
      String(a.id).localeCompare(String(b.id))
  );
  const offset = Math.abs(Math.trunc(Number(options.offset) || 0)) % sorted.length;
  const rotated = [...sorted.slice(offset), ...sorted.slice(0, offset)];
  return rotated.slice(0, limit);
}

/* --------------------------------------------------------------------------
   Statistiques détaillées de session et exercices ciblés
   -------------------------------------------------------------------------- */

export const SESSION_THEMES = Object.freeze({
  en: [
    { id: "daily", label: "Vie quotidienne", description: "Routines, achats, transports, météo" },
    { id: "travel", label: "Voyage", description: "Réservations, directions, hébergement, activités" },
    { id: "work", label: "Travail & Tech", description: "Réunions, emails, cybersécurité, outils, IA" },
    { id: "conversation", label: "Conversations naturelles", description: "Discussions informelles, opinions, anecdotes, humour" },
    { id: "culture", label: "Culture & Politique", description: "Littérature, cinéma, musique, actualité, politique, société" }
  ],
  pt: [
    { id: "daily", label: "Vie quotidienne", description: "Routines, courses, famille, maison" },
    { id: "travel", label: "Voyage", description: "Transports, hébergement, tourisme, restaurant" },
    { id: "work", label: "Travail & Tech", description: "Bureau, réunions, outils numériques, emails" },
    { id: "conversation", label: "Conversations naturelles", description: "Bavardage, opinions, projets, anecdotes" },
    { id: "culture", label: "Culture & Politique", description: "Livres, cinéma, musique, actualité, politique et société" }
  ]
});

export function getSessionThemes(trackId) {
  return SESSION_THEMES[trackId] || SESSION_THEMES.en;
}

/** Calcule les stats détaillées par catégorie d'exercices terminés dans la session. */
export function computeSessionStats(session) {
  const stats = {
    total: session.doneCount || 0,
    correct: session.correctCount || 0,
    byType: {},
    byCategory: {},
    byTheme: {},
    avgTimePerQuestion: 0,
    errors: []
  };

  if (!session.items || session.items.length === 0) return stats;

  let totalTime = 0;
  let answeredCount = 0;

  for (const itemState of session.items) {
    if (!itemState.submitted) continue;
    const item = itemState.item;
    if (!item) continue;

    answeredCount += 1;
    const itemTime = itemState.timeSpentSec || 0;
    totalTime += itemTime;

    // Par type
    const type = item.type || "unknown";
    if (!stats.byType[type]) stats.byType[type] = { total: 0, correct: 0 };
    stats.byType[type].total += 1;
    if (itemState.correct) stats.byType[type].correct += 1;

    // Par catégorie de lacune
    const category = item.gapCategory || "autre";
    if (!stats.byCategory[category]) stats.byCategory[category] = { total: 0, correct: 0 };
    stats.byCategory[category].total += 1;
    if (itemState.correct) stats.byCategory[category].correct += 1;

    // Par thème
    const theme = item.theme || "sans thème";
    if (!stats.byTheme[theme]) stats.byTheme[theme] = { total: 0, correct: 0 };
    stats.byTheme[theme].total += 1;
    if (itemState.correct) stats.byTheme[theme].correct += 1;

    // Erreurs détaillées
    if (!itemState.correct) {
      stats.errors.push({
        itemId: item.id,
        type,
        theme,
        gapCategory: category,
        userAnswer: itemState.answer != null ? String(itemState.answer) : "",
        correctAnswer: exerciseCorrectAnswer ? exerciseCorrectAnswer(item) : (item.answers?.[0] || item.correctIndex),
        explanation: item.explanation || "",
        aiFeedback: itemState.aiFeedback || null,
        timeSpentSec: itemTime
      });
    }
  }

  stats.avgTimePerQuestion = answeredCount > 0 ? Math.round(totalTime / answeredCount) : 0;
  return stats;
}

/** Construit un résumé structuré pour le diagnostic IA. */
export function buildSessionSummaryForDiagnostic(trackId, session, stats) {
  const track = getTrack(trackId) || TRACKS.en;
  const onboarding = session.trackProgress?.onboarding;

  // Compter les réponses "Je ne sais pas"
  const unknownCount = session.items?.filter(
    (itemState) => itemState.isUnknown === true
  ).length || 0;

  return {
    track: trackId,
    trackLabel: track.label,
    level: onboarding?.reading?.cefr || track.startCefr,
    durationSec: session.elapsedSec || 0,
    totalExercises: stats.total,
    correctExercises: stats.correct,
    unknownAnswers: unknownCount,
    translationClicks: session.translationClicks || 0,
    accuracy: stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0,
    avgTimePerQuestion: stats.avgTimePerQuestion,
    byType: Object.fromEntries(
      Object.entries(stats.byType).map(([type, data]) => [type, { total: data.total, correct: data.correct, accuracy: data.total > 0 ? Math.round((data.correct / data.total) * 100) : 0 }])
    ),
    byCategory: Object.fromEntries(
      Object.entries(stats.byCategory).map(([cat, data]) => [cat, { total: data.total, correct: data.correct, accuracy: data.total > 0 ? Math.round((data.correct / data.total) * 100) : 0 }])
    ),
    byTheme: Object.fromEntries(
      Object.entries(stats.byTheme).map(([theme, data]) => [theme, { total: data.total, correct: data.correct, accuracy: data.total > 0 ? Math.round((data.correct / data.total) * 100) : 0 }])
    ),
    errors: stats.errors.map((e) => ({
      type: e.type,
      theme: e.theme,
      gapCategory: e.gapCategory,
      userAnswer: e.userAnswer,
      correctAnswer: e.correctAnswer,
      explanation: e.explanation,
      aiFeedback: e.aiFeedback ? { corrected: e.aiFeedback.corrected, explanationFr: e.aiFeedback.explanationFr } : null,
      isUnknown: e.isUnknown === true
    }))
  };
}

/**
 * Construit une file de mini-session ciblée (4-6 exercices) sur un point faible donné.
 * Utilise la génération IA si disponible, sinon repli local via buildGapExercises.
 */
export async function buildTargetedMiniSession(trackId, trackProgress, weakPoint, options = {}) {
  const { count = 5, settings = null, level = null } = options;
  const targetCount = Math.min(6, Math.max(4, Math.trunc(Number(count) || 5)));

  // Si on a les réglages API, tenter génération IA ciblée
  if (settings && isApiConfigured(settings)) {
    const { generateExercises } = await import("./api.js");
    const cefrLevel = level || trackProgress?.onboarding?.reading?.cefr || getTrack(trackId)?.startCefr || "A1";
    const profile = buildLearnerProfile(trackId, trackProgress);
    // On force le type d'exercice selon la catégorie de la lacune
    const typeMap = {
      grammaire: "cloze",
      conjugaison: "cloze",
      vocabulaire: "reading",
      prepositions: "cloze",
      syntaxe: "order",
      orthographe: "cloze",
      comprehension: "reading",
      expression: "free",
      "faux-amis": "reading",
      autre: "cloze"
    };
    const preferredType = typeMap[weakPoint.category] || "cloze";

    try {
      const result = await generateExercises({
        settings,
        track: trackId,
        level: cefrLevel,
        gaps: [{ category: weakPoint.category, label: weakPoint.label, count: 1 }],
        count: targetCount,
        profile,
        requiredTypes: [preferredType],
        exactCount: false
      });
      if (result.ok && result.exercises && result.exercises.length >= 4) {
        return { ok: true, exercises: result.exercises.slice(0, targetCount), source: "ai" };
      }
    } catch (err) {
      // Ignore, fallback local
    }
  }

  // Repli local : sélection dans la banque via buildGapExercises + filtre par catégorie
  const pool = getAllItems(trackId, trackProgress).filter(
    (item) => item.gapCategory === weakPoint.category
  );
  if (pool.length >= targetCount) {
    const selected = pool.slice(0, targetCount);
    return { ok: true, exercises: selected, source: "local" };
  }

  // Sinon, exercices de lacunes généraux
  const gapExercises = buildGapExercises(trackId, trackProgress, { count: targetCount });
  return { ok: true, exercises: gapExercises, source: "local" };
}

/**
 * Construit une file de révision à partir des erreurs enregistrées pour un parcours.
 * Priorise les erreurs non révisées, les plus récentes d'abord.
 * Retourne un tableau d'objets { item, error } compatibles avec la file de session.
 */
export function buildErrorReviewQueue(trackId, trackProgress, options = {}) {
  const { now = Date.now(), limit = 5 } = options;
  const errors = Array.isArray(trackProgress?.errors) ? [...trackProgress.errors] : [];
  if (errors.length === 0) return [];

  const bank = getBank(trackId);
  const byId = new Map();
  for (const item of bank) {
    if (item && item.id) byId.set(item.id, item);
  }

  // Aussi inclure les exercices personnalisés
  const custom = Array.isArray(trackProgress.customExercises) ? trackProgress.customExercises : [];
  for (const item of custom) {
    if (item && item.id) byId.set(item.id, item);
  }

  const reviewed = new Set();
  const queue = [];

  // D'abord les erreurs non révisées (plus récentes d'abord)
  for (const error of errors) {
    if (queue.length >= limit) break;
    if (error.reviewed) continue;
    let item = byId.get(error.itemId);
    if (!item && error.originalItem) item = error.originalItem;
    if (!item) continue;
    reviewed.add(error.itemId);
    queue.push({ item, error });
  }

  // Compléter avec des erreurs déjà révisées si besoin
  if (queue.length < limit) {
    for (const error of errors) {
      if (queue.length >= limit) break;
      if (!error.itemId || reviewed.has(error.itemId)) continue;
      let item = byId.get(error.itemId);
      if (!item && error.originalItem) item = error.originalItem;
      if (!item) continue;
      reviewed.add(error.itemId);
      queue.push({ item, error });
    }
  }

  return queue;
}