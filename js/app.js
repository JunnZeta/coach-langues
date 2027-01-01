/**
 * app.js — Couche interface de Coach Langues IA.
 *
 * Seul module autorisé à toucher au DOM et à la synthèse vocale :
 * - routeur par hash (#/accueil, #/onboarding, #/session, #/ecriture, #/progres, #/reglages) ;
 * - rendu 100 % sécurisé via le helper `h()` (createElement + textContent, jamais d'innerHTML) ;
 * - chrono de session (5 minutes), SRS, lacunes, streak et mode hors-ligne ;
 * - synthèse vocale via window.speechSynthesis avec locale forcée (en-US / pt-BR).
 */

import {
  TRACKS,
  EXERCISE_INSTRUCTIONS,
  getGapCategoryLabel,
  getOnboarding
} from "./data.js";
import {
  loadProgress,
  addError,
  getRecentErrors,
  clearErrors,
  saveProgress,
  getSettings,
  saveSettings,
  buildExportString,
  validateImport,
  importProgress,
  resetProgress,
  sanitizeCustomExercise,
  isStorageAvailable,
  getSeenSentences,
  addSeenSentence,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_FALLBACK_BASE_URL,
  DEFAULT_FALLBACK_MODEL,
  KNOWN_PROVIDERS
} from "./storage.js";
import {
  RATING_OPTIONS,
  buildErrorReviewQueue,
  scoreOnboarding,
  isItemCorrect,
  isOnboardingAnswerCorrect,
  applyRating,
  buildSessionQueue,
  buildGapExercises,
  pickWritingPrompts,
  addGap,
  getTopGaps,
  getBlockingItems,
  getStrengths,
  recordSession,
  findItem,
  countMasteredItems,
  toDateKey,
  buildLearnerProfile,
  getSessionThemes,
  computeSessionStats,
  buildSessionSummaryForDiagnostic,
  buildTargetedMiniSession,
  exerciseCorrectAnswer
} from "./session.js";
import {
  isApiConfigured,
  isFallbackApiConfigured,
  correctWriting,
  generateExercises,
  evaluateAnswer,
  diagnoseSession
} from "./api.js";

/* --------------------------------------------------------------------------
   État global de l'application (runtime)
   -------------------------------------------------------------------------- */

const VIEWS = ["accueil", "onboarding", "session", "ecriture", "progres", "reglages", "erreurs"];
const VIEW_TITLES = {
  accueil: "Accueil",
  onboarding: "Diagnostic",
  session: "Session express",
  ecriture: "Défis d’écriture",
  progres: "Ma progression",
  erreurs: "Mes erreurs",
  reglages: "Réglages"
};

const TYPE_LABELS = {
  reading: "Compréhension",
  order: "Remise en ordre",
  cloze: "Texte à trous",
  free: "Expression libre"
};

const SESSION_DURATION_SEC = 300;

const DIMENSION_LABELS = {
  reading: "Compréhension écrite",
  writing: "Expression écrite"
};

const MODE_LABELS = {
  session: "Session",
  writing: "Écriture"
};

const appState = {
  progress: loadProgress(),
  settings: getSettings(),
  view: "accueil",
  previousView: null,
  onboarding: null,
  session: null,
  pendingSession: null,
  writing: null,
  generating: false,
  generationOrigin: null,
  generationToken: 0,
  lastGenerated: null,
  storageWarned: false,
  errorExplanations: {}
};

/* --------------------------------------------------------------------------
   Helper DOM sécurisé : h() — jamais d'innerHTML
   -------------------------------------------------------------------------- */

const BOOLEAN_PROPS = new Set([
  "checked",
  "disabled",
  "selected",
  "hidden",
  "open",
  "required",
  "readOnly",
  "autofocus",
  "multiple"
]);

function applyProp(element, key, value) {
  if (value === null || value === undefined || value === false) return;

  if (key === "class" || key === "className") {
    element.className = String(value);
    return;
  }
  if (key === "dataset" && typeof value === "object") {
    for (const [dataKey, dataValue] of Object.entries(value)) {
      if (dataValue !== null && dataValue !== undefined) {
        element.dataset[dataKey] = String(dataValue);
      }
    }
    return;
  }
  if (key.startsWith("on") && typeof value === "function") {
    element.addEventListener(key.slice(2).toLowerCase(), value);
    return;
  }
  if (key === "value") {
    element.value = String(value);
    return;
  }
  if (BOOLEAN_PROPS.has(key)) {
    element[key] = Boolean(value);
    return;
  }
  if (key === "htmlFor") {
    element.htmlFor = String(value);
    return;
  }
  if (key === "textContent") {
    element.textContent = String(value);
    return;
  }
  if (key === "style" && typeof value === "object") {
    for (const [styleProp, styleValue] of Object.entries(value)) {
      if (styleValue !== null && styleValue !== undefined) {
        element.style.setProperty(styleProp, String(styleValue));
      }
    }
    return;
  }
  if (key.startsWith("aria-") || key.startsWith("data-")) {
    element.setAttribute(key, value === true ? "" : String(value));
    return;
  }
  if (value === true) {
    element.setAttribute(key, "");
    return;
  }
  element.setAttribute(key, String(value));
}

function appendChildren(element, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) {
      appendChildren(element, child);
    } else if (child instanceof Node) {
      element.appendChild(child);
    } else {
      element.appendChild(document.createTextNode(String(child)));
    }
  }
}

/** Crée un élément DOM : les textes passent toujours par des nœuds texte. */
function h(tag, props, ...children) {
  const element = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      applyProp(element, key, value);
    }
  }
  appendChildren(element, children);
  return element;
}

function clear(element) {
  if (element) element.replaceChildren();
}

function setProgressWidth(bar, percent) {
  if (!bar) return;
  const safe = Math.min(100, Math.max(0, Number(percent) || 0));
  bar.style.width = `${safe}%`;
}

function badge(text, variant = "") {
  return h("span", { class: `badge${variant ? ` badge--${variant}` : ""}` }, text);
}

/** Libellé court d'une provenance (IA / session / hors-ligne) pour les badges. */
function sourceLabel(source) {
  if (source === "ai") return "IA";
  if (source === "offline") return "Hors-ligne";
  if (source === "session") return "Session";
  return null;
}

/** Badge de provenance affiché à côté d'un exercice ou d'une erreur. */
function sourceBadge(source) {
  const label = sourceLabel(source);
  if (!label) return null;
  return badge(label, "badge--source");
}

function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.trunc(Number(totalSeconds) || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function formatDateFr(dateKey) {
  if (typeof dateKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "";
  const [year, month, day] = dateKey.split("-");
  return `${day}/${month}/${year}`;
}

/* --------------------------------------------------------------------------
   Notifications, dialogues et persistance
   -------------------------------------------------------------------------- */

function showToast(message, variant = "info") {
  const region = document.getElementById("toast-region");
  if (!region) return;
  const toast = h(
    "div",
    {
      class: `toast${variant === "error" ? " toast--error" : variant === "success" ? " toast--success" : ""}`,
      role: "status"
    },
    message
  );
  region.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 4800);
}

function announce(message) {
  const region = document.getElementById("sr-announcer");
  if (region) region.textContent = message;
}

function persistProgress() {
  const saved = saveProgress(appState.progress);
  if (!saved && !appState.storageWarned) {
    appState.storageWarned = true;
    showToast(
      "Stockage local indisponible : la progression reste en mémoire pour cet onglet.",
      "error"
    );
  }
  return saved;
}

function persistSettings(patch) {
  appState.settings = saveSettings(patch);
  return appState.settings;
}

/** Boîte de dialogue de confirmation accessible (élément natif <dialog>). */
function confirmDialog({ title, message, confirmLabel = "Confirmer", cancelLabel = "Annuler", danger = false }) {
  return new Promise((resolve) => {
    let dialog;
    const close = (value) => {
      if (dialog && dialog.open) dialog.close();
      if (dialog) dialog.remove();
      resolve(value);
    };

    dialog = h(
      "dialog",
      {
        class: "dialog",
        "aria-labelledby": "confirm-dialog-title",
        onCancel: (event) => {
          event.preventDefault();
          close(false);
        }
      },
      h(
        "div",
        { class: "dialog__header" },
        h("h2", { class: "dialog__title", id: "confirm-dialog-title" }, title)
      ),
      h("div", { class: "dialog__body" }, h("p", null, message)),
      h(
        "div",
        { class: "dialog__actions" },
        h(
          "button",
          { type: "button", class: "btn btn--secondary", onClick: () => close(false) },
          cancelLabel
        ),
        h(
          "button",
          {
            type: "button",
            class: `btn ${danger ? "btn--danger" : "btn--primary"}`,
            onClick: () => close(true)
          },
          confirmLabel
        )
      )
    );
    if (typeof dialog.showModal !== "function") {
      dialog.remove();
      resolve(window.confirm(message));
      return;
    }
    document.body.appendChild(dialog);
    try {
      dialog.showModal();
    } catch {
      dialog.remove();
      resolve(window.confirm(message));
    }
  });
}

/* --------------------------------------------------------------------------
   Synthèse vocale (locale forcée : en-US pour l'anglais, pt-BR pour le portugais)
   -------------------------------------------------------------------------- */

function isSpeechSupported() {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance === "function"
  );
}

function speakText(text, trackId) {
  const track = TRACKS[trackId];
  if (!track || typeof text !== "string" || !text.trim()) return;
  if (!appState.settings.prefs.voiceEnabled) {
    showToast("Synthèse vocale désactivée dans les réglages.");
    return;
  }
  if (!isSpeechSupported()) {
    showToast("Synthèse vocale non disponible sur cet appareil.");
    return;
  }

  try {
    const synthesis = window.speechSynthesis;
    const locale = trackId === "pt" ? "pt-BR" : "en-US";
    const userRate = appState.settings.prefs.ttsRate || 1.0;
    synthesis.cancel();

    const utterance = new window.SpeechSynthesisUtterance(text);
    // Règle stricte : locale imposée par le parcours, jamais par une donnée externe.
    utterance.lang = locale;
    // Applique la vitesse utilisateur (0.75 / 1.0 / 1.25) avec un léger ajustement pour pt-BR
    utterance.rate = trackId === "pt" ? userRate * 0.94 : userRate;

    // La voix locale est optionnelle : sans voix correspondante installée,
    // on laisse le navigateur synthétiser la langue demandée via utterance.lang.
    let voices = [];
    try {
      voices =
        typeof synthesis.getVoices === "function" ? synthesis.getVoices() : [];
    } catch {
      voices = [];
    }
    const targetLocale = locale.toLowerCase();
    const normalized = (voice) =>
      String(voice?.lang || "").replace("_", "-").toLowerCase();
    const exactVoice = Array.isArray(voices)
      ? voices.find((candidate) => normalized(candidate) === targetLocale)
      : null;
    // Repli uniquement pour l'anglais (jamais de voix pt-PT pour le pt-BR).
    const fallbackVoice =
      !exactVoice && trackId === "en" && Array.isArray(voices)
        ? voices.find((candidate) => normalized(candidate).startsWith("en-"))
        : null;
    const voice = exactVoice || fallbackVoice;
    if (voice) utterance.voice = voice;

    // Chromium peut laisser la synthèse en pause : resume() débloque speak().
    if (typeof synthesis.resume === "function") synthesis.resume();
    synthesis.speak(utterance);
  } catch {
    showToast("Lecture audio impossible sur cet appareil.");
  }
}

function listenButton(text, trackId, label = "Écouter") {
  if (typeof text !== "string" || !text.trim()) return null;
  const supported = isSpeechSupported();
  const enabled = supported && appState.settings.prefs.voiceEnabled;
  const title = !supported
    ? "Synthèse vocale non disponible sur cet appareil"
    : !appState.settings.prefs.voiceEnabled
      ? "Synthèse vocale désactivée dans les réglages"
      : "Écouter à voix haute";
  return h(
    "button",
    {
      type: "button",
      class: "btn btn--listen btn--sm",
      disabled: !enabled,
      title,
      "aria-label": `${label} (${TRACKS[trackId]?.locale || ""})`,
      onClick: () => speakText(text, trackId)
    },
    "🔊 ",
    label
  );
}

/* --------------------------------------------------------------------------
   Dictée vocale (SpeechRecognition) pour exercices libres
   -------------------------------------------------------------------------- */

function isSpeechRecognitionSupported() {
  if (typeof window === "undefined") return false;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  return typeof SpeechRecognition === "function";
}

function startDictation(trackId, current, textareaElement) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    showToast("Reconnaissance vocale non disponible sur ce navigateur.");
    return;
  }

  const locale = trackId === "pt" ? "pt-BR" : "en-US";
  const recognition = new SpeechRecognition();
  recognition.lang = locale;
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  const btn = document.querySelector('[aria-label="Dicter la réponse à la voix"]');
  const originalText = btn ? btn.innerHTML : "";
  if (btn) {
    btn.innerHTML = '<span class="icon" aria-hidden="true">⏺</span> En écoute…';
    btn.disabled = true;
  }

  let finalTranscript = "";

  recognition.onresult = (event) => {
    let interimTranscript = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += transcript + " ";
      } else {
        interimTranscript += transcript;
      }
    }
    const displayText = (finalTranscript + interimTranscript).trim();
    if (textareaElement) {
      textareaElement.value = displayText;
      current.answer = displayText;
    }
  };

  recognition.onerror = (event) => {
    if (event.error !== "no-speech" && event.error !== "aborted") {
      showToast(`Erreur de dictée : ${event.error}`);
    }
  };

  recognition.onend = () => {
    if (btn) {
      btn.innerHTML = originalText;
      btn.disabled = false;
    }
    const validateButton = document.getElementById("session-validate-btn");
    if (validateButton && current.answer && String(current.answer).trim()) {
      validateButton.disabled = false;
    }
  };

  try {
    recognition.start();
  } catch {
    if (btn) {
      btn.innerHTML = originalText;
      btn.disabled = false;
    }
    showToast("Impossible de démarrer la dictée.");
  }
}

/* --------------------------------------------------------------------------
   Navigation et rendu général
   -------------------------------------------------------------------------- */

function parseRoute() {
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0].trim().toLowerCase();
  return VIEWS.includes(raw) ? raw : "accueil";
}

function go(view) {
  const target = VIEWS.includes(view) ? view : "accueil";
  const hash = `#/${target}`;
  if (window.location.hash === hash) {
    render();
  } else {
    window.location.hash = hash;
  }
}

function redirect(view) {
  const hash = `#/${view}`;
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  }
}

function renderNav(activeView) {
  const nav = document.getElementById("main-nav");
  if (!nav) return;
  const links = [
    { id: "accueil", label: "Accueil" },
    { id: "session", label: "Session" },
    { id: "ecriture", label: "Écriture" },
    { id: "progres", label: "Progrès" },
    { id: "reglages", label: "Réglages" },
    { id: "erreurs", label: "Erreurs" }
  ];
  nav.replaceChildren(
    ...links.map((link) =>
      h(
        "a",
        {
          class: `nav-link${activeView === link.id ? " is-active" : ""}`,
          href: `#/${link.id}`,
          "aria-current": activeView === link.id ? "page" : null
        },
        link.label
      )
    )
  );
}

function buildErrorView() {
  return h(
    "section",
    { class: "card view" },
    h("h1", { class: "view__title" }, "Oups, une erreur inattendue est survenue"),
    h(
      "p",
      { class: "lead" },
      "Recharge la page pour continuer. Ta progression enregistrée n’est pas affectée."
    ),
    h(
      "button",
      { type: "button", class: "btn btn--primary", onClick: () => window.location.reload() },
      "Recharger la page"
    )
  );
}

function buildView(view) {
  switch (view) {
    case "onboarding":
      return buildOnboardingView();
    case "session":
      return buildSessionView();
    case "ecriture":
      return buildWritingView();
    case "progres":
      return buildProgressView();
    case "erreurs":
      return buildErrorsView();
    case "reglages":
      return buildSettingsView();
    case "themes":
      return buildThemeSelectionView();
    case "accueil":
    default:
      return buildHomeView();
  }
}

function render({ keepScroll = false } = {}) {
  // Redirection vers la sélection de thèmes si en attente
  if (appState.pendingThemeSelection && parseRoute() !== "themes") {
    window.location.hash = "#/themes";
    return;
  }

  appState.view = parseRoute();
  const main = document.getElementById("app");
  if (!main) return;

  if (appState.view !== "session") stopSession();
  if (appState.view !== "onboarding") appState.onboarding = null;
  if (appState.view !== "ecriture") appState.writing = null;
  if (appState.generating && appState.view !== appState.generationOrigin) {
    appState.generating = false;
    appState.generationOrigin = null;
    appState.generationToken += 1;
  }

  renderNav(appState.view);

  let viewNode;
  try {
    viewNode = buildView(appState.view);
  } catch (error) {
    viewNode = buildErrorView();
  }
  main.replaceChildren(viewNode);
  if (appState.view === "session") {
    ensureSessionTimer();
    updateSessionTimerDom();
  }

  document.title = `${VIEW_TITLES[appState.view] || "Coach Langues IA"} — Coach Langues IA`;
  if (!keepScroll) window.scrollTo({ top: 0, behavior: "auto" });
  main.focus({ preventScroll: true });
  appState.previousView = appState.view;
}

/* --------------------------------------------------------------------------
   Utilitaires d'état, de rendu et de session
   -------------------------------------------------------------------------- */

function getActiveTrackId() {
  const id = appState.progress?.activeTrack;
  return id === "en" || id === "pt" ? id : null;
}

function getTrackProgress(trackId) {
  return appState.progress.tracks[trackId];
}

function selectTrack(trackId) {
  if (!TRACKS[trackId]) return;
  appState.progress.activeTrack = trackId;
  persistProgress();
  refreshView();
}

/** Reconstruit la vue courante sans réinitialiser son état (session, diagnostic…). */
function refreshView({ focus = null } = {}) {
  const main = document.getElementById("app");
  if (!main) return;
  let viewNode;
  try {
    viewNode = buildView(appState.view);
  } catch {
    viewNode = buildErrorView();
  }
  main.replaceChildren(viewNode);
  if (appState.view === "session") {
    ensureSessionTimer();
    updateSessionTimerDom();
  }
  if (focus) {
    const target = main.querySelector(focus);
    if (target && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
    }
  }
}

function clearSessionTimer() {
  const session = appState.session;
  if (session && session.timerId) {
    window.clearInterval(session.timerId);
    session.timerId = null;
  }
}

/** Arrête le chrono et oublie la session en cours (appelé en quittant la vue). */
function stopSession() {
  clearSessionTimer();
  appState.session = null;
}

/** Met le chronomètre de session en pause pendant une attente IA (compteur réentrant). */
function pauseSessionTimer(session) {
  if (!session || appState.session !== session || session.finished) return;
  session.aiPendingCount = Math.max(0, Number(session.aiPendingCount) || 0) + 1;
  session.timerPaused = true;
  clearSessionTimer();
}

/** Relance le chronomètre dès que toutes les attentes IA de la session sont terminées. */
function resumeSessionTimer(session) {
  if (!session || appState.session !== session) return;
  session.aiPendingCount = Math.max(0, (Number(session.aiPendingCount) || 0) - 1);
  if (session.aiPendingCount > 0) return;
  session.timerPaused = false;
  if (session.finished || appState.view !== "session") return;
  ensureSessionTimer();
  updateSessionTimerDom();
}

function ensureSessionTimer() {
  const session = appState.session;
  if (!session || session.finished || session.timerId || session.timerPaused) return;
  session.timerId = window.setInterval(() => {
    const current = appState.session;
    if (!current || current.finished) {
      clearSessionTimer();
      return;
    }
    current.remainingSec = Math.max(0, current.remainingSec - 1);
    if (current.remainingSec <= 0) {
      updateSessionTimerDom();
      finishSession("timeout");
      return;
    }
    updateSessionTimerDom();
  }, 1000);
}

/** Met à jour le chrono et sa barre sans reconstruire toute la vue. */
function updateSessionTimerDom() {
  const session = appState.session;
  if (!session) return;
  const remaining = Math.max(0, session.remainingSec);
  const timerEl = document.getElementById("session-timer");
  if (timerEl) {
    timerEl.textContent = formatDuration(remaining);
    timerEl.classList.toggle("is-low", remaining <= 60);
  }
  const bar = document.getElementById("session-time-bar");
  if (bar) {
    const percent = (remaining / SESSION_DURATION_SEC) * 100;
    bar.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    bar.classList.toggle("progress__bar--warning", remaining <= 120 && remaining > 60);
    bar.classList.toggle("progress__bar--danger", remaining <= 60);
  }
  const progress = document.getElementById("session-time-progress");
  if (progress) progress.setAttribute("aria-valuenow", String(remaining));
}

function feedbackBox({
  id,
  correct,
  explanation = "",
  correctAnswer = "",
  correctAnswerLabel = "Réponse attendue : ",
  title = null,
  coachNote = null,
  variant = null,
  source = null,
  onExplain = null
}) {
  const variantClass =
    variant === "warning"
      ? "feedback--warning"
      : correct
        ? "feedback--correct"
        : "feedback--wrong";
  const meta = [];
  if (source) meta.push(sourceBadge(source));
  if (!correct && onExplain) {
    meta.push(
      h(
        "button",
        {
          type: "button",
          class: "btn btn--secondary btn--sm",
          onClick: onExplain
        },
        "🇫🇷 Explication en français"
      )
    );
  }
  return h(
    "div",
    {
      id,
      class: `feedback ${variantClass}`,
      role: "status",
      tabindex: "-1"
    },
    h(
      "p",
      { class: "feedback__title" },
      title || (correct ? "Bonne réponse !" : "Réponse à revoir")
    ),
    meta.length > 0 ? h("div", { class: "cluster" }, ...meta) : null,
    explanation ? h("p", { class: "feedback__text" }, explanation) : null,
    !correct && correctAnswer
      ? h("p", { class: "feedback__text" }, correctAnswerLabel, correctAnswer)
      : null,
    coachNote ? h("p", { class: "feedback__coach" }, coachNote) : null
  );
}

/**
 * Prépare l'affichage d'un retour éventuellement enrichi par le Coach IA.
 * En cas de repli hors-ligne, le retour local reste toujours affiché.
 */
function feedbackBoxWithAi({
  id,
  correct,
  explanation = "",
  correctAnswer = "",
  correctAnswerLabel = "Réponse attendue : ",
  aiFeedback = null,
  source = null,
  onExplain = null
}) {
  let title = null;
  let coachNote = null;
  let variant = null;
  let explanationText = explanation;
  let answerText = correctAnswer;

  if (aiFeedback && aiFeedback.source === "ai") {
    title = correct ? "Validé par le Coach IA" : "Réponse à revoir";
    if (typeof aiFeedback.explanationFr === "string" && aiFeedback.explanationFr.trim()) {
      explanationText = aiFeedback.explanationFr;
    }
    if (correct && typeof aiFeedback.corrected === "string" && aiFeedback.corrected.trim()) {
      const original = String(aiFeedback.answer || "").trim().toLowerCase();
      const corrected = aiFeedback.corrected.trim();
      if (original !== corrected.toLowerCase()) {
        coachNote = `Formulation du Coach IA : ${corrected}`;
      }
    }
  } else if (aiFeedback && aiFeedback.source === "offline") {
    const reason = aiFeedback.message || "Le coach IA est indisponible.";
    if (aiFeedback.modelAnswer) {
      title = "Corrigé indicatif — mode hors-ligne";
      variant = "warning";
      explanationText = `${reason}${explanation ? ` ${explanation}` : ""}`;
      answerText = "";
      coachNote = `Réponse modèle : ${aiFeedback.modelAnswer}`;
    } else {
      coachNote = `Mode hors-ligne : ${reason}`;
    }
  }

  return feedbackBox({
    id,
    correct,
    explanation: explanationText,
    correctAnswer: answerText,
    correctAnswerLabel,
    title,
    coachNote,
    variant,
    source,
    onExplain
  });
}

/* --------------------------------------------------------------------------
   Accueil
   -------------------------------------------------------------------------- */

function buildHomeView() {
  const activeId = getActiveTrackId();
  const activeTrack = activeId ? TRACKS[activeId] : null;
  const activeProgress = activeId ? getTrackProgress(activeId) : null;
  const onboardingDone = Boolean(activeProgress?.onboarding?.done);
  const apiReady = isApiConfigured(appState.settings);

  // Bouton principal de l'accueil : la session 100 % Coach IA dès qu'une clé
  // API est configurée. Sans clé, il reste visible mais désactivé.
  const coachButton = activeId
    ? h(
        "button",
        {
          id: "coach-session-btn",
          type: "button",
          class: `btn btn--lg ${apiReady ? "btn--primary" : "btn--secondary"}`,
          disabled: !apiReady || appState.generating,
          title: apiReady
            ? "Génère 6 exercices personnalisés à partir de ton profil complet"
            : "Configure ta clé API dans les réglages pour activer le mode Coach IA intégral",
          onClick: handleGenerateCoachSession
        },
        appState.generating
          ? h(
              "span",
              { class: "loading" },
              h("span", { class: "spinner", "aria-hidden": "true" }),
              "Génération de ta session IA…"
            )
          : "Session 100 % Coach IA (adaptée à mes lacunes)"
      )
    : null;

  const hero = h(
    "section",
    { class: "hero" },
    h(
      "div",
      { class: "stack" },
      h("p", { class: "eyebrow" }, "Coach Langues IA"),
      h(
        "h1",
        { class: "hero__title" },
        "Progresse en anglais et en portugais brésilien, 5 minutes à la fois"
      ),
      h(
        "p",
        { class: "hero__text" },
        "Des sessions courtes et ciblées, un diagnostic pour partir du bon niveau et un coach IA optionnel qui s’adapte à tes lacunes. Tout fonctionne aussi hors-ligne."
      ),
      h(
        "div",
        { class: "cluster" },
        activeId
          ? [
              coachButton,
              h(
                "button",
                {
                  type: "button",
                  class: "btn btn--primary btn--lg",
                  onClick: () => {
                    const trackId = getActiveTrackId();
                    if (trackId) {
                      appState.pendingThemeSelection = trackId;
                      refreshView();
                    }
                  }
                },
                onboardingDone ? "Lancer ma session de 5 min" : "Faire mon diagnostic"
              )
            ]
          : h(
              "button",
              {
                type: "button",
                class: "btn btn--primary btn--lg",
                onClick: () => {
                  const section = document.getElementById("choix-parcours");
                  if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              },
              "Choisir mon parcours"
            ),
        h("a", { class: "btn btn--secondary btn--lg", href: "#/progres" }, "Voir ma progression")
      )
    ),
    activeId
      ? buildHomePulse(activeId, activeTrack, activeProgress)
      : h(
          "aside",
          { class: "card" },
          h("h2", { class: "card__title" }, "Comment ça marche ?"),
          h(
            "ul",
            { class: "list" },
            h(
              "li",
              { class: "list__item list__item--muted" },
              h("span", { class: "list__item-title" }, "1. Diagnostic rapide"),
              h("span", { class: "list__item-meta" }, "8 questions")
            ),
            h(
              "li",
              { class: "list__item list__item--muted" },
              h("span", { class: "list__item-title" }, "2. Sessions de 5 min"),
              h("span", { class: "list__item-meta" }, "3 types locaux + expression IA")
            ),
            h(
              "li",
              { class: "list__item list__item--muted" },
              h("span", { class: "list__item-title" }, "3. Coach IA optionnel"),
              h("span", { class: "list__item-meta" }, "repli hors-ligne")
            )
          )
        )
  );

  const trackSelection = h(
    "section",
    { class: "stack", id: "choix-parcours" },
    h(
      "div",
      { class: "view__header" },
      h("h2", { class: "card__title" }, "Choisis ton parcours"),
      h(
        "p",
        { class: "lead" },
        "Chaque parcours garde son propre niveau, ses statistiques et ses lacunes."
      )
    ),
    h(
      "div",
      { class: "grid grid--2" },
      Object.keys(TRACKS).map((trackId) => buildHomeTrackCard(trackId))
    )
  );

  const activeActions = activeId
    ? h(
        "section",
        { class: "card card--accent stack" },
        h(
          "div",
          { class: "view__header" },
          h("p", { class: "eyebrow" }, "Prochaine étape"),
          h("h2", { class: "card__title" }, activeTrack.label),
          h(
            "p",
            { class: "card__subtitle" },
            onboardingDone
              ? "Ton diagnostic est enregistré : lance une session ou un défi d’écriture."
              : "Fais le diagnostic en 8 questions pour calibrer tes exercices."
          )
        ),
        h(
          "div",
          { class: "cluster" },
          onboardingDone
            ? [
                h(
                  "button",
                  {
                    type: "button",
                    class: `btn ${apiReady ? "btn--secondary" : "btn--primary"}`,
                    onClick: () => go("session")
                  },
                  "Session express (5 min)"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn--secondary",
                    onClick: () => go("ecriture")
                  },
                  "Défi d’écriture"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn--ghost",
                    onClick: () => {
                      appState.onboarding = null;
                      go("onboarding");
                    }
                  },
                  "Refaire le diagnostic"
                )
              ]
            : [
                h(
                  "button",
                  {
                    type: "button",
                    class: apiReady ? "btn btn--secondary" : "btn btn--primary",
                    onClick: () => go("onboarding")
                  },
                  "Faire le diagnostic"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn--secondary",
                    onClick: () => go("session")
                  },
                  "Session libre"
                )
              ]
        ),
        !apiReady
          ? h(
              "p",
              { class: "small muted" },
              "Le mode Coach IA intégral s’active dès qu’une clé API est enregistrée dans les réglages. En attendant, la session express locale reste disponible."
            )
          : null
      )
    : null;

  return h("div", { class: "stack stack--lg" }, hero, trackSelection, activeActions);
}

function buildThemeSelectionView() {
  const trackId = appState.pendingThemeSelection;
  if (!trackId) return go("accueil");
  const track = TRACKS[trackId];
  const themes = getSessionThemes(trackId);
  const currentSelection = appState.settings?.prefs?.sessionThemes || [];

  const handleThemeToggle = (themeId) => {
    const selection = [...(appState.settings?.prefs?.sessionThemes || [])];
    const index = selection.indexOf(themeId);
    if (index >= 0) {
      selection.splice(index, 1);
    } else {
      selection.push(themeId);
    }
    appState.settings = {
      ...appState.settings,
      prefs: { ...appState.settings.prefs, sessionThemes: selection }
    };
    saveSettings(appState.settings);
    refreshView();
  };

  const handleConfirm = () => {
    appState.pendingThemeSelection = null;
    go("session");
  };

  const handleCancel = () => {
    appState.pendingThemeSelection = null;
    go("accueil");
  };

  const selectedCount = currentSelection.length;
  const allSelected = selectedCount === themes.length;

  return h(
    "section",
    { class: "card view" },
    h(
      "div",
      { class: "view__header" },
      h("p", { class: "eyebrow" }, `Parcours ${track.label}`),
      h("h1", { class: "view__title" }, "Choisis tes thèmes"),
      h(
        "p",
        { class: "lead" },
        "Sélectionne un ou plusieurs thèmes pour ta session. Les exercices mélangeront les registres (standard et parlé naturel)."
      )
    ),
    h(
      "div",
      { class: "stack" },
      themes.map((theme) =>
        h(
          "label",
          {
            class: `theme-card${currentSelection.includes(theme.id) ? " is-selected" : ""}`,
            onClick: () => handleThemeToggle(theme.id)
          },
          h("input", {
            type: "checkbox",
            checked: currentSelection.includes(theme.id),
            onClick: (e) => e.stopPropagation()
          }),
          h("span", { class: "theme-card__label" }, theme.label),
          h("span", { class: "theme-card__desc" }, theme.description)
        )
      )
    ),
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn--secondary",
          onClick: handleCancel
        },
        "Annuler"
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--primary",
          disabled: selectedCount === 0,
          onClick: handleConfirm
        },
        `Valider (${selectedCount} thème${selectedCount > 1 ? "s" : ""})`
      )
    )
  );
}

function buildHomePulse(trackId, track, trackProgress) {
  const streak = trackProgress?.stats?.streak?.current || 0;
  const totalExercises = trackProgress?.stats?.totalExercises || 0;
  const onboarding = trackProgress?.onboarding;
  return h(
    "aside",
    { class: "card card--accent stack" },
    h(
      "div",
      { class: "cluster cluster--between" },
      badge(track.label, `badge--${trackId}`),
      badge(track.locale)
    ),
    h("h2", { class: "card__title" }, "Ton entraînement"),
    h(
      "div",
      { class: "cluster" },
      badge(`Série : ${streak} j`, streak > 0 ? "badge--success" : ""),
      badge(`${totalExercises} exercice${totalExercises > 1 ? "s" : ""}`),
      onboarding?.done
        ? [
            badge(`${DIMENSION_LABELS.reading} : ${onboarding.reading.cefr}`, "badge--cefr"),
            badge(`${DIMENSION_LABELS.writing} : ${onboarding.writing.cefr}`, "badge--cefr")
          ]
        : badge("Diagnostic à faire", "badge--warning")
    ),
    h(
      "p",
      { class: "muted small" },
      onboarding?.done
        ? "Ton parcours est calibré sur tes niveaux de compréhension et d’expression."
        : "Le diagnostic dure environ 3 minutes et ajuste la difficulté des exercices."
    )
  );
}

function buildHomeTrackCard(trackId) {
  const track = TRACKS[trackId];
  const trackProgress = getTrackProgress(trackId);
  const active = getActiveTrackId() === trackId;
  const onboardingDone = Boolean(trackProgress?.onboarding?.done);
  return h(
    "button",
    {
      type: "button",
      class: `track-card track-card--${trackId}`,
      "aria-pressed": active ? "true" : "false",
      onClick: () => selectTrack(trackId)
    },
    h(
      "span",
      { class: "track-card__top" },
      h(
        "span",
        { class: "cluster" },
        badge(track.label, `badge--${trackId}`),
        active ? badge("Parcours actif", "badge--success") : null
      ),
      h("span", { class: "badge badge--cefr" }, track.locale)
    ),
    h("span", { class: "track-card__title" }, track.label),
    h("span", { class: "track-card__desc" }, track.description),
    h(
      "span",
      { class: "track-card__meta" },
      badge(`Départ ${track.startCefr}`),
      badge(`Objectif ${track.targetCefr}`),
      onboardingDone
        ? badge("Diagnostic fait", "badge--success")
        : badge("Diagnostic à faire", "badge--warning")
    )
  );
}

/* --------------------------------------------------------------------------
   Onboarding : diagnostic en 8 questions
   -------------------------------------------------------------------------- */

function ensureOnboardingState(trackId) {
  if (!appState.onboarding || appState.onboarding.trackId !== trackId) {
    appState.onboarding = {
      trackId,
      index: 0,
      answers: {},
      aiAccepted: {},
      selected: null,
      draft: "",
      checked: false,
      evaluating: false,
      aiFeedback: null,
      result: null
    };
  }
  return appState.onboarding;
}

function resetOnboardingState() {
  const trackId = getActiveTrackId();
  appState.onboarding = null;
  if (trackId) ensureOnboardingState(trackId);
}

function onboardingCorrectAnswer(question) {
  if (Array.isArray(question.options) && Number.isInteger(question.correctIndex)) {
    return question.options[question.correctIndex] || "";
  }
  if (Array.isArray(question.answers)) {
    const seen = new Set();
    return question.answers
      .filter((entry) => {
        const n = String(entry).trim();
        if (!n || seen.has(n)) return false;
        seen.add(n);
        return true;
      })
      .join(" / ");
  }
  return "";
}

function buildOnboardingView() {
  const trackId = getActiveTrackId();
  if (!trackId) {
    return h(
      "section",
      { class: "card onboarding view" },
      h(
        "div",
        { class: "view__header" },
        h("p", { class: "eyebrow" }, "Diagnostic"),
        h("h1", { class: "view__title" }, "Choisis d’abord ton parcours"),
        h(
          "p",
          { class: "lead" },
          "Le diagnostic est propre à chaque langue. Sélectionne celle que tu veux évaluer."
        )
      ),
      h(
        "div",
        { class: "cluster" },
        Object.keys(TRACKS).map((id) =>
          h(
            "button",
            {
              type: "button",
              class: "btn btn--primary",
              onClick: () => {
                appState.progress.activeTrack = id;
                persistProgress();
                appState.onboarding = null;
                refreshView();
              }
            },
            `Diagnostic ${TRACKS[id].label}`
          )
        )
      )
    );
  }

  const state = ensureOnboardingState(trackId);
  if (state.result) return buildOnboardingResult(trackId, state);

  const questions = getOnboarding(trackId);
  if (questions.length === 0) return buildErrorView();
  if (state.index < 0 || state.index >= questions.length) state.index = 0;

  const track = TRACKS[trackId];
  const question = questions[state.index];
  const total = questions.length;
  const isMcq = question.format === "mcq";
  const selected = state.selected;
  const checked = state.checked;
  const evaluating = state.evaluating === true;
  const locked = checked || evaluating;

  const dots = h(
    "div",
    { class: "steps" },
    h(
      "div",
      { class: "steps__dots", "aria-hidden": "true" },
      questions.map((_, index) =>
        h("span", {
          class: `step-dot${index < state.index ? " is-done" : index === state.index ? " is-current" : ""}`
        })
      )
    ),
    h("span", { class: "small muted" }, `Question ${state.index + 1} / ${total}`)
  );

  const questionBody = [];
  if (isMcq) {
    if (question.text) {
      questionBody.push(h("p", { class: "passage" }, question.text));
      if (question.audioText) {
        const listen = listenButton(question.audioText, trackId);
        if (listen) questionBody.push(h("div", { class: "cluster" }, listen));
      }
    }
    if (question.question) {
      questionBody.push(h("p", { class: "question" }, question.question));
    }
    questionBody.push(
      h(
        "div",
        { class: "options", role: "group", "aria-label": "Choix de réponse" },
        (question.options || []).map((option, index) => {
          const isCorrectOption = index === question.correctIndex;
          let variant = "";
          if (checked) {
            if (isCorrectOption) variant = " is-correct";
            else if (index === selected) variant = " is-wrong";
            else variant = " is-dimmed";
          } else if (index === selected) {
            variant = " is-selected";
          }
          return h(
            "button",
            {
              type: "button",
              class: `option${variant}`,
              disabled: locked,
              "aria-pressed": index === selected ? "true" : "false",
              onClick: () => {
                if (locked) return;
                state.selected = index;
                refreshView();
              }
            },
            h(
              "span",
              { class: "option__letter", "aria-hidden": "true" },
              String.fromCharCode(65 + index)
            ),
            h("span", { class: "option__label" }, option)
          );
        })
      )
    );
  } else {
    if (question.prompt) questionBody.push(h("p", { class: "passage" }, question.prompt));
    questionBody.push(
      h(
        "div",
        { class: "field" },
        h("label", { class: "field__label", htmlFor: "onboarding-answer-input" }, "Ta réponse"),
        h("input", {
          id: "onboarding-answer-input",
          class: "input answer-input",
          type: "text",
          value: state.draft,
          placeholder: trackId === "pt" ? "Écris en portugais brésilien…" : "Write in English…",
          disabled: locked,
          autocomplete: "off",
          autocapitalize: "off",
          spellcheck: "false",
          "aria-describedby": "onboarding-answer-hint",
          onInput: (event) => {
            state.draft = event.target.value;
            const validateButton = document.getElementById("onboarding-validate-btn");
            if (validateButton) {
              validateButton.disabled =
                state.evaluating || state.draft.trim().length === 0;
            }
          },
          onKeydown: (event) => {
            if (event.key === "Enter" && !locked) {
              event.preventDefault();
              handleOnboardingValidate();
            }
          }
        }),
        h(
          "p",
          { class: "field__hint", id: "onboarding-answer-hint" },
          question.format === "cloze"
            ? "Complète le trou avec la forme qui convient."
            : "Traduis la phrase demandée dans la langue cible."
        )
      )
    );
  }

  const canValidate =
    !evaluating && (isMcq ? selected !== null : state.draft.trim().length > 0);
  const answer = isMcq ? selected : state.draft;
  const correct = checked
    ? isOnboardingAnswerCorrect(question, answer) ||
      state.aiAccepted?.[question.id] === true
    : false;

  return h(
    "section",
    { class: "card onboarding view" },
    h(
      "div",
      { class: "view__header" },
      h(
        "div",
        { class: "cluster cluster--between" },
        h("p", { class: "eyebrow" }, `Diagnostic ${track.label}`),
        badge(track.locale, `badge--${trackId}`)
      ),
      h("h1", { class: "view__title" }, `Évalue ton niveau en ${track.label.toLowerCase()}`),
      h(
        "p",
        { class: "view__subtitle" },
        "Réponds sans dictionnaire : ce diagnostic calibre la compréhension écrite et l’expression écrite."
      )
    ),
    dots,
    h(
      "div",
      { class: "exercise" },
      h(
        "div",
        { class: "exercise__meta" },
        badge(DIMENSION_LABELS[question.dimension] || "Général"),
        badge(question.cefr, "badge--cefr")
      ),
      h("p", { class: "exercise__instruction" }, question.instruction || ""),
      ...questionBody,
      checked
        ? feedbackBoxWithAi({
            id: "onboarding-feedback",
            correct,
            explanation: question.explanation || "",
            correctAnswer: onboardingCorrectAnswer(question),
            aiFeedback: state.aiFeedback
          })
        : null,
      h(
        "div",
        { class: "form-actions" },
        checked
          ? h(
              "button",
              {
                type: "button",
                class: "btn btn--primary",
                onClick: handleOnboardingNext
              },
              state.index + 1 >= total ? "Voir mes résultats" : "Question suivante"
            )
          : h(
              "button",
              {
                id: "onboarding-validate-btn",
                type: "button",
                class: "btn btn--primary",
                disabled: !canValidate,
                onClick: handleOnboardingValidate
              },
              evaluating
                ? h(
                    "span",
                    { class: "loading" },
                    h("span", { class: "spinner", "aria-hidden": "true" }),
                    "Évaluation par le Coach IA…"
                  )
                : "Valider"
            )
      )
    )
  );
}

function finishOnboardingCheck(state, question, answer, correct, aiFeedback) {
  state.answers[question.id] = answer;
  state.checked = true;
  state.evaluating = false;
  state.aiFeedback = aiFeedback || null;
  announce(correct ? "Bonne réponse." : "Réponse incorrecte.");
  refreshView({ focus: "#onboarding-feedback" });
}

async function runOnboardingAiEvaluation(trackId, state, question, answer) {
  const index = state.index;
  state.evaluating = true;
  state.aiFeedback = null;
  refreshView();

  let response;
  try {
    response = await evaluateAnswer({
      settings: appState.settings,
      track: trackId,
      level: question.cefr || TRACKS[trackId].startCefr,
      mode: question.format || "reponse",
      prompt: question.prompt || "",
      sentence: question.format === "cloze" ? question.prompt || "" : "",
      expectedAnswers: Array.isArray(question.answers) ? question.answers : [],
      answer
    });
  } catch {
    response = {
      ok: false,
      code: "NETWORK",
      message:
        "Le coach IA est injoignable. Vérification locale appliquée pour cette question."
    };
  }

  // L'utilisateur a pu quitter la vue ou changer de parcours pendant l'appel.
  if (appState.onboarding !== state || state.index !== index || state.checked) {
    return;
  }

  if (response && response.ok && response.data) {
    const accepted = response.data.accepted === true;
    if (accepted) state.aiAccepted[question.id] = true;
    const aiFeedback = {
      source: "ai",
      accepted,
      explanationFr: response.data.explanationFr,
      corrected: response.data.corrected,
      answer
    };
    finishOnboardingCheck(state, question, answer, accepted, aiFeedback);
    return;
  }

  const aiFeedback = {
    source: "offline",
    message:
      response?.message ||
      "Le coach IA est indisponible. Vérification locale appliquée pour cette question."
  };
  finishOnboardingCheck(state, question, answer, false, aiFeedback);
}

function handleOnboardingValidate() {
  const trackId = getActiveTrackId();
  if (!trackId) return;
  const state = ensureOnboardingState(trackId);
  if (state.checked || state.evaluating) return;
  const questions = getOnboarding(trackId);
  const question = questions[state.index];
  if (!question) return;

  let answer;
  const isMcq = question.format === "mcq";
  if (isMcq) {
    if (state.selected === null || !Number.isInteger(state.selected)) return;
    answer = state.selected;
  } else {
    const input = document.getElementById("onboarding-answer-input");
    const draft = input ? input.value : state.draft;
    state.draft = draft;
    if (!draft.trim()) return;
    answer = draft;
  }

  const localCorrect = isOnboardingAnswerCorrect(question, answer);
  // Mode Coach IA intégral : toute réponse libre non exacte est évaluée en
  // contexte automatiquement (sans bouton secondaire).
  if (!isMcq && !localCorrect && isApiConfigured(appState.settings)) {
    runOnboardingAiEvaluation(trackId, state, question, answer);
    return;
  }

  finishOnboardingCheck(state, question, answer, localCorrect, null);
}

function handleOnboardingNext() {
  const trackId = getActiveTrackId();
  if (!trackId) return;
  const state = ensureOnboardingState(trackId);
  const questions = getOnboarding(trackId);
  if (state.evaluating) return;

  if (state.index + 1 >= questions.length) {
    const result = scoreOnboarding(trackId, state.answers, {
      aiAccepted: state.aiAccepted
    });
    const trackProgress = getTrackProgress(trackId);
    trackProgress.onboarding = {
      done: true,
      reading: result.reading,
      writing: result.writing
    };
    persistProgress();
    state.result = result;
    state.checked = false;
    state.evaluating = false;
    state.aiFeedback = null;
    announce("Diagnostic terminé. Tes niveaux sont enregistrés.");
    refreshView();
    return;
  }

  state.index += 1;
  state.selected = null;
  state.draft = "";
  state.checked = false;
  state.evaluating = false;
  state.aiFeedback = null;
  refreshView();
}

function buildOnboardingResult(trackId, state) {
  const track = TRACKS[trackId];
  const result = state.result;
  const levels = [
    { key: "reading", title: DIMENSION_LABELS.reading, data: result.reading },
    { key: "writing", title: DIMENSION_LABELS.writing, data: result.writing }
  ];

  return h(
    "section",
    { class: "card onboarding view" },
    h(
      "div",
      { class: "view__header" },
      h("p", { class: "eyebrow" }, `Diagnostic ${track.label} terminé`),
      h("h1", { class: "view__title" }, "Voici ton niveau de départ"),
      h(
        "p",
        { class: "lead" },
        "Ces niveaux servent à calibrer la difficulté des exercices et des défis d’écriture. Tu pourras toujours les ajuster en refaisant le diagnostic."
      )
    ),
    h(
      "div",
      { class: "levels-result" },
      levels.map((level) =>
        h(
          "div",
          { class: "level-result" },
          h("span", { class: "level-result__label" }, level.title),
          h("span", { class: "level-result__value" }, level.data.cefr),
          h("span", { class: "small muted" }, `${level.data.score} % de réussite`)
        )
      )
    ),
    h(
      "p",
      { class: "muted small" },
      trackId === "pt"
        ? "Le parcours portugais démarre en A1 : priorité au portugais brésilien (pt-BR) et aux bases concrètes."
        : "Le parcours anglais vise B1/B2 avec des contenus variés et des expressions naturelles."
    ),
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        { type: "button", class: "btn btn--primary", onClick: () => go("session") },
        "Démarrer une session de 5 min"
      ),
      h(
        "button",
        { type: "button", class: "btn btn--secondary", onClick: () => go("ecriture") },
        "Défi d’écriture"
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--ghost",
          onClick: () => {
            resetOnboardingState();
            refreshView();
          }
        },
        "Refaire le diagnostic"
      ),
      h(
        "button",
        { type: "button", class: "btn btn--ghost", onClick: () => go("accueil") },
        "Retour à l’accueil"
      )
    )
  );
}

/* --------------------------------------------------------------------------
   Session express : file SRS, chrono de 5 minutes et auto-évaluation
   -------------------------------------------------------------------------- */

function makeTokenPool(tokens) {
  const pool = (Array.isArray(tokens) ? tokens : []).map((text, index) => ({
    uid: `t${index}`,
    text
  }));
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swapIndex]] = [pool[swapIndex], pool[index]];
  }
  return pool;
}

function createCurrentExercise(item) {
  const base = {
    answer: null,
    submitted: false,
    correct: false,
    evaluating: false,
    aiFeedback: null,
    pool: [],
    ordered: []
  };
  if (!item || item.type === "reading") return base;
  if (item.type === "order") {
    return {
      ...base,
      answer: [],
      pool: makeTokenPool(item.tokens)
    };
  }
  return { ...base, answer: "" };
}

function startSessionState(trackId, queue, message = null) {
  appState.session = {
    trackId,
    items: queue,
    index: 0,
    doneCount: 0,
    correctCount: 0,
    remainingSec: SESSION_DURATION_SEC,
    elapsedSec: 0,
    finished: false,
    endReason: "",
    message: message || null,
    current: createCurrentExercise(queue[0]),
    timerId: null,
    timerPaused: false,
    aiPendingCount: 0
  };
}

function launchSessionWith(queue, message = null) {
  const trackId = getActiveTrackId();
  if (!trackId || !Array.isArray(queue) || queue.length === 0) return false;
  stopSession();
  appState.pendingSession = { trackId, queue, message };
  if (parseRoute() === "session") {
    refreshView();
  } else {
    window.location.hash = "#/session";
  }
  return true;
}

function buildSessionBar(trackId, session) {
  const track = TRACKS[trackId];
  const item = session.items[session.index];
  const status = item ? `Question ${session.index + 1} / ${session.items.length}` : "Session";
  const remaining = Math.max(0, session.remainingSec);
  const percent =
    Math.min(100, Math.max(0, (remaining / SESSION_DURATION_SEC) * 100));
  return h(
    "div",
    { class: "card card--flat session-bar" },
    h(
      "div",
      { class: "session-bar__top" },
      h(
        "div",
        { class: "session-bar__info" },
        badge(track.label, `badge--${trackId}`),
        badge(status, "badge--info"),
        item ? badge(TYPE_LABELS[item.type] || "Exercice") : null
      ),
      h(
        "div",
        { class: "cluster" },
        h(
          "span",
          {
            id: "session-timer",
            class: `timer${remaining <= 60 ? " is-low" : ""}`,
            "aria-label": "Temps restant"
          },
          formatDuration(remaining)
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--ghost btn--sm",
            onClick: handleStopSession
          },
          "Terminer"
        )
      )
    ),
    h(
      "div",
      {
        id: "session-time-progress",
        class: "progress progress--lg",
        role: "progressbar",
        "aria-label": "Temps restant",
        "aria-valuemin": "0",
        "aria-valuemax": String(SESSION_DURATION_SEC),
        "aria-valuenow": String(remaining)
      },
      h("div", {
        id: "session-time-bar",
        class: "progress__bar",
        style: { width: `${percent}%` }
      })
    ),
    session.message
      ? h("div", { class: "banner" }, h("p", null, session.message))
      : null
  );
}

function buildSessionView() {
  const trackId = getActiveTrackId();
  if (!trackId) {
    return h(
      "section",
      { class: "card view" },
      h(
        "div",
        { class: "view__header" },
        h("p", { class: "eyebrow" }, "Session express"),
        h("h1", { class: "view__title" }, "Choisis ton parcours"),
        h(
          "p",
          { class: "lead" },
          "Sélectionne la langue que tu veux travailler pendant cette session de 5 minutes."
        )
      ),
      h(
        "div",
        { class: "cluster" },
        Object.keys(TRACKS).map((id) =>
          h(
            "button",
            {
              type: "button",
              class: "btn btn--primary",
              onClick: () => {
                appState.progress.activeTrack = id;
                persistProgress();
                stopSession();
                appState.pendingSession = null;
                refreshView();
              }
            },
            `Session ${TRACKS[id].label}`
          )
        )
      )
    );
  }

  if (appState.session && appState.session.trackId !== trackId) {
    stopSession();
  }

  if (!appState.session) {
    let queue = [];
    let message = null;
    if (
      appState.pendingSession &&
      appState.pendingSession.trackId === trackId &&
      Array.isArray(appState.pendingSession.queue)
    ) {
      queue = appState.pendingSession.queue;
      message = appState.pendingSession.message || null;
      appState.pendingSession = null;
    } else {
      appState.pendingSession = null;
      const selectedThemes = appState.settings?.prefs?.sessionThemes || [];
      queue = buildSessionQueue(trackId, getTrackProgress(trackId), {
        size: 10,
        themes: selectedThemes.length > 0 ? selectedThemes : null
      });
    }
    if (!Array.isArray(queue) || queue.length === 0) {
      return h(
        "section",
        { class: "card view" },
        h(
          "div",
          { class: "view__header" },
          h("h1", { class: "view__title" }, "Aucun exercice disponible"),
          h(
            "p",
            { class: "lead" },
            "La banque locale ne contient aucun exercice pour ce parcours. Vérifie les réglages ou réessaie plus tard."
          )
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--primary",
            onClick: () => go("accueil")
          },
          "Retour à l’accueil"
        )
      );
    }
    startSessionState(trackId, queue, message);
  }

  const session = appState.session;
  if (session.finished) return buildSessionSummary(trackId, session);

  const item = session.items[session.index];
  if (!item) {
    finishSession("completed");
    return buildSessionSummary(trackId, appState.session);
  }

  return h(
    "div",
    { class: "stack stack--lg" },
    buildSessionBar(trackId, session),
    buildExerciseCard(trackId, session, item)
  );
}

function buildExerciseCard(trackId, session, item) {
  const current = session.current;
  const instruction = item.instruction || EXERCISE_INSTRUCTIONS[item.type] || "";
  const locked = current.submitted || current.evaluating === true;
  const meta = [
    badge(item.theme || "Exercice"),
    badge(item.cefr || "", "badge--cefr"),
    item.gapCategory ? badge(getGapCategoryLabel(item.gapCategory)) : null
  ];

  const content = [];
  let canSubmit = false;

  if (item.type === "reading") {
    const passageText = item.text || "";
    let showTranslation = false;
    let translation = "";

    const handleTranslate = async () => {
      if (showTranslation) {
        showTranslation = false;
        refreshView();
        return;
      }
      if (!isApiConfigured(appState.settings)) {
        showToast("Configure une clé API dans les réglages pour la traduction.", "error");
        return;
      }
      // Incrémenter le compteur de clics de traduction
      const session = appState.session;
      if (session) {
        session.translationClicks = (session.translationClicks || 0) + 1;
      }
      try {
        const { evaluateAnswer } = await import("./api.js");
        const trackProgress = getTrackProgress(trackId);
        const level = trackProgress?.onboarding?.reading?.cefr || track.startCefr;
        const response = await evaluateAnswer({
          settings: appState.settings,
          track: trackId,
          level,
          mode: "translate",
          prompt: `Traduis en français : ${passageText}`,
          sentence: "",
          expectedAnswers: [],
          answer: ""
        });
        if (response.ok && response.data) {
          translation = response.data.explicationDetaillee || response.data.explanationFr || response.data.corrected || "Traduction non disponible.";
        } else {
          translation = "Impossible de traduire : " + (response.message || "erreur inconnue");
        }
      } catch (err) {
        translation = "Erreur de traduction : " + String(err);
      }
      showTranslation = true;
      refreshView();
    };

    content.push(
      h(
        "div",
        { class: "passage-with-translation" },
        h("p", { class: "passage" }, passageText),
        h(
          "div",
          { class: "cluster" },
          item.audioText ? listenButton(item.audioText, trackId) : null,
          h(
            "button",
            {
              type: "button",
              class: "btn btn--secondary btn--sm",
              onClick: handleTranslate,
              "aria-label": "Traduire le passage en français"
            },
            showTranslation ? "Masquer traduction" : "🌐 Traduire"
          )
        )
      )
    );

    if (showTranslation && translation) {
      content.push(
        h("div", { class: "translation-box" }, h("p", null, translation))
      );
    }
    content.push(h("p", { class: "question" }, item.question || ""));
    content.push(
      h(
        "div",
        { class: "options", role: "group", "aria-label": "Choix de réponse" },
        (Array.isArray(item.options) ? item.options : []).map((option, index) => {
          let variant = "";
          if (current.submitted) {
            if (index === item.correctIndex) variant = " is-correct";
            else if (index === current.answer) variant = " is-wrong";
            else variant = " is-dimmed";
          } else if (index === current.answer) {
            variant = " is-selected";
          }
          return h(
            "button",
            {
              type: "button",
              class: `option${variant}`,
              disabled: locked,
              "aria-pressed": index === current.answer ? "true" : "false",
              onClick: () => {
                if (locked) return;
                current.answer = index;
                refreshView();
              }
            },
            h(
              "span",
              { class: "option__letter", "aria-hidden": "true" },
              String.fromCharCode(65 + index)
            ),
            h("span", { class: "option__label" }, option)
          );
        })
      )
    );
    canSubmit = Number.isInteger(current.answer);
  } else if (item.type === "order") {
    const tokenByUid = new Map(current.pool.map((token) => [token.uid, token]));
    const orderedZone = h(
      "div",
      {
        class: `answer-zone${current.ordered.length === 0 ? " is-empty" : ""}`,
        "aria-label": "Ta phrase"
      },
      current.ordered.length === 0
        ? h(
            "span",
            { class: "answer-zone__placeholder" },
            "Clique sur les mots dans le bon ordre…"
          )
        : current.ordered.map((uid) => {
            const token = tokenByUid.get(uid);
            return h(
              "button",
              {
                type: "button",
                class: "token token--in-answer",
                disabled: locked,
                title: "Retirer ce mot",
                onClick: () => {
                  if (locked) return;
                  current.ordered = current.ordered.filter((value) => value !== uid);
                  current.answer = current.ordered.map(
                    (value) => tokenByUid.get(value)?.text || ""
                  );
                  refreshView();
                }
              },
              token ? token.text : ""
            );
          })
    );
    const poolZone = h(
      "div",
      { class: "tokens", "aria-label": "Mots disponibles" },
      current.pool.map((token) => {
        const used = current.ordered.includes(token.uid);
        return h(
          "button",
          {
            type: "button",
            class: `token${used ? " is-used" : ""}`,
            disabled: locked || used,
            onClick: () => {
              if (locked || used) return;
              current.ordered.push(token.uid);
              current.answer = current.ordered.map(
                (value) => tokenByUid.get(value)?.text || ""
              );
              refreshView();
            }
          },
          token.text
        );
      })
    );
    content.push(orderedZone, poolZone);
    canSubmit =
      current.ordered.length === (Array.isArray(item.tokens) ? item.tokens.length : 0);
  } else if (item.type === "cloze") {
    const sentence = typeof item.sentence === "string" ? item.sentence : "";
    const [before, ...afterParts] = sentence.split("___");
    const input = h("input", {
      id: "cloze-answer-input",
      class: "fill-blank__input",
      type: "text",
      value: current.answer || "",
      disabled: locked,
      placeholder: "…",
      "aria-label": "Mot manquant",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
      onInput: (event) => {
        current.answer = event.target.value;
        const validateButton = document.getElementById("session-validate-btn");
        if (validateButton) {
          validateButton.disabled =
            current.evaluating || !String(current.answer || "").trim();
        }
      },
      onKeydown: (event) => {
        if (event.key === "Enter" && !locked) {
          event.preventDefault();
          validateCurrentExercise();
        }
      }
    });
    const clozeLine = h("p", { class: "fill-blank" });
    if (before) clozeLine.appendChild(document.createTextNode(before));
    clozeLine.appendChild(input);
    const after = afterParts.join("___");
    if (after) clozeLine.appendChild(document.createTextNode(after));
    content.push(clozeLine);
    if (item.audioText && current.submitted) {
      const listen = listenButton(item.audioText, trackId);
      if (listen) content.push(h("div", { class: "cluster" }, listen));
    }
    canSubmit =
      !current.evaluating && Boolean(String(current.answer || "").trim());
  } else if (item.type === "free") {
    content.push(h("p", { class: "passage" }, item.prompt || ""));
    const keyPoints = Array.isArray(item.keyPoints)
      ? item.keyPoints.filter((point) => typeof point === "string" && point.trim())
      : [];
    if (keyPoints.length > 0) {
      content.push(
        h(
          "div",
          { class: "stack stack--sm" },
          h("p", { class: "small muted" }, "Conseils du Coach IA :"),
          h(
            "ul",
            { class: "list" },
            keyPoints.map((point) =>
              h(
                "li",
                { class: "list__item list__item--muted" },
                h("span", { class: "list__item-title" }, point)
              )
            )
          )
        )
      );
    }
    const textarea = h("textarea", {
      id: "free-answer-input",
      class: "textarea",
      rows: "5",
      maxlength: "2000",
      placeholder:
        trackId === "pt"
          ? "Escreva sua resposta em português brasileiro…"
          : "Write your answer in English…",
      value: current.answer || "",
      disabled: locked,
      "aria-label": "Ta réponse",
      onInput: (event) => {
        current.answer = event.target.value;
        const validateButton = document.getElementById("session-validate-btn");
        if (validateButton) {
          validateButton.disabled =
            current.evaluating || !String(current.answer || "").trim();
        }
      }
    });
    const rawMinWords = Math.trunc(Number(item.minWords) || 0);

    // Bouton de dictée vocale (SpeechRecognition)
    const dictationButton = !locked && isSpeechRecognitionSupported()
      ? h(
          "button",
          {
            type: "button",
            class: "btn btn--secondary btn--sm",
            "aria-label": "Dicter la réponse à la voix",
            onClick: () => startDictation(trackId, current, textarea)
          },
          h("span", { class: "icon", "aria-hidden": "true" }, "🎤"),
          " Dicter"
        )
      : null;

    if (dictationButton) {
      content.push(h("div", { class: "cluster" }, dictationButton));
    }

    const minWords =
      rawMinWords >= 5 ? rawMinWords : trackId === "pt" ? 12 : 20;
    content.push(
      h(
        "div",
        { class: "field" },
        h(
          "label",
          { class: "field__label", htmlFor: "free-answer-input" },
          "Ta réponse"
        ),
        textarea,
        h(
          "p",
          { class: "field__hint" },
          `Écris au moins ${minWords} mots dans la langue cible.`
        )
      )
    );
    if (current.submitted && item.audioText) {
      const listen = listenButton(item.audioText, trackId, "Écouter la réponse modèle");
      if (listen) content.push(h("div", { class: "cluster" }, listen));
    }
    canSubmit =
      !current.evaluating && Boolean(String(current.answer || "").trim());
  } else {
    content.push(h("p", { class: "muted" }, "Type d’exercice non reconnu."));
  }

  if (current.submitted) {
    if (item.type === "order" && item.audioText) {
      const listen = listenButton(item.audioText, trackId);
      if (listen) content.push(h("div", { class: "cluster" }, listen));
    }
    content.push(
      feedbackBoxWithAi({
        id: "exercise-feedback",
        correct: current.correct,
        explanation: item.explanation || "",
        correctAnswer: exerciseCorrectAnswer(item),
        correctAnswerLabel:
          item.type === "free" ? "Réponse modèle : " : "Réponse attendue : ",
        aiFeedback: current.aiFeedback,
        source: current.aiFeedback ? current.aiFeedback.source : null,
        onExplain: () => requestExerciseExplanation(item, current, trackId)
      })
    );
  }

  const actions = [];
  if (!current.submitted) {
    // Bouton "Je ne sais pas" — enregistre comme statut "unknown" (distinct d'une erreur aléatoire)
    const handleDontKnow = () => {
      const session = appState.session;
      if (!session || session.finished) return;
      const item = session.items[session.index];
      const current = session.current;
      if (!item || !current || current.submitted || current.evaluating) return;
      current.submitted = true;
      current.correct = false;
      current.answer = "[Je ne sais pas]";
      current.isUnknown = true;
      session.doneCount += 1;
      // Enregistrer l'erreur avec flag unknown
      const trackProgress = getTrackProgress(session.trackId);
      const expected = exerciseCorrectAnswer(item);
      const errorEntry = addError(session.trackId, {
        label: item.theme || TYPE_LABELS[item.type] || "Exercice",
        type: item.type,
        userAnswer: "[Je ne sais pas]",
        correctAnswer: expected,
        correction: "",
        theme: item.theme || "",
        gapCategory: item.gapCategory || "autre",
        itemId: item.id,
        occurredAt: Date.now(),
        source: "session",
        isUnknown: true,
        originalItem: item
      });
      if (errorEntry && Array.isArray(trackProgress.errors)) {
        trackProgress.errors.push(errorEntry);
      }
      if (item.gapCategory) {
        addGap(trackProgress, {
          category: item.gapCategory,
          label: `${item.theme || TYPE_LABELS[item.type]} — ${TYPE_LABELS[item.type]}`,
          source: "session"
        });
      }
      persistProgress();
      announce("Réponse enregistrée comme 'Je ne sais pas'.");
      refreshView({ focus: "#exercise-feedback" });
    };

    actions.push(
      h(
        "div",
        { class: "exercise-actions" },
        h(
          "button",
          {
            id: "session-validate-btn",
            type: "button",
            class: "btn btn--primary",
            disabled: !canSubmit || current.evaluating === true,
            onClick: validateCurrentExercise
          },
          current.evaluating
            ? h(
                "span",
                { class: "loading" },
                h("span", { class: "spinner", "aria-hidden": "true" }),
                "Évaluation par le Coach IA…"
              )
            : "Valider"
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--secondary",
            disabled: current.evaluating === true,
            onClick: handleDontKnow,
            "aria-label": "Je ne sais pas — signale une lacune pure à l'IA"
          },
          "🤷 Je ne sais pas"
        )
      )
    );
  } else {
    actions.push(
      h(
        "div",
        { class: "stack stack--sm" },
        h(
          "p",
          { class: "small muted" },
          "Auto-évalue ta maîtrise pour programmer la révision (SRS 4 niveaux) :"
        ),
        h(
          "div",
          { class: "ratings" },
          RATING_OPTIONS.map((option) =>
            h(
              "button",
              {
                type: "button",
                class: `rating-btn rating-btn--${option.id}`,
                onClick: () => handleRating(option.id)
              },
              option.label,
              h("small", null, option.hint)
            )
          )
        )
      )
    );
  }

  return h(
    "section",
    { class: "card exercise", id: "exercise-card" },
    h("div", { class: "exercise__meta" }, ...meta),
    h("h2", { class: "card__title", id: "exercise-title" }, TYPE_LABELS[item.type] || "Exercice"),
    instruction
      ? h("p", { class: "exercise__instruction" }, instruction)
      : null,
    ...content,
    ...actions
  );
}

function finalizeSessionExercise(session, item, current, options = {}) {
  const { correct = false, aiFeedback = null, gap = null } = options;
  if (
    appState.session !== session ||
    session.current !== current ||
    current.submitted ||
    session.finished
  ) {
    return;
  }

  current.evaluating = false;
  current.submitted = true;
  current.correct = Boolean(correct);
  current.aiFeedback = aiFeedback || null;
  session.doneCount += 1;
  if (current.correct) session.correctCount += 1;

  if (!current.correct) {
    const trackProgress = getTrackProgress(session.trackId);
    const expected = exerciseCorrectAnswer(item);
    const userAnswer =
      current.answer != null
        ? Array.isArray(current.answer)
          ? current.answer.join(" ")
          : String(current.answer)
        : "";
    const correction = current.aiFeedback?.corrected || current.aiFeedback?.explanationFr || "";
    const errorEntry = addError(session.trackId, {
      label: item.theme || TYPE_LABELS[item.type] || "Exercice",
      type: item.type,
      userAnswer,
      correctAnswer: expected,
      correction,
      theme: item.theme || "",
      gapCategory: item.gapCategory || "autre",
      itemId: item.id,
      occurredAt: Date.now(),
      source: current.aiFeedback?.source === "ai" ? "ai" : "session",
      originalItem: item
    });
    if (errorEntry && Array.isArray(trackProgress.errors)) {
      trackProgress.errors.push(errorEntry);
    }
    if (gap && typeof gap.label === "string" && gap.label.trim()) {
      addGap(trackProgress, {
        category: gap.category || item.gapCategory || "autre",
        label: gap.label,
        source: gap.source || "ai"
      });
    } else {
      addGap(trackProgress, {
        category: item.gapCategory || "autre",
        label: `${item.theme || TYPE_LABELS[item.type]} — ${TYPE_LABELS[item.type] || "Exercice"}`,
        source: aiFeedback?.source === "ai" ? "ai" : "session"
      });
    }
  }
  persistProgress();
  announce(current.correct ? "Bonne réponse." : "Réponse incorrecte.");
  refreshView({ focus: "#exercise-feedback" });
}

async function runSessionClozeEvaluation(session, item, current) {
  current.evaluating = true;
  current.aiFeedback = null;
  pauseSessionTimer(session);
  refreshView();

  let response;
  try {
    response = await evaluateAnswer({
      settings: appState.settings,
      track: session.trackId,
      level: item.cefr || TRACKS[session.trackId].startCefr,
      mode: "cloze",
      sentence: item.sentence || "",
      expectedAnswers: Array.isArray(item.answers) ? item.answers : [],
      answer: current.answer
    });
  } catch {
    response = {
      ok: false,
      code: "NETWORK",
      message:
        "Le coach IA est injoignable. Évaluation locale appliquée pour cet exercice."
    };
  } finally {
    resumeSessionTimer(session);
  }

  if (
    appState.session !== session ||
    session.current !== current ||
    current.submitted ||
    session.finished
  ) {
    return;
  }

  if (response && response.ok && response.data) {
    const accepted = response.data.accepted === true;
    const aiFeedback = {
      source: "ai",
      accepted,
      explanationFr: response.data.explanationFr,
      corrected: response.data.corrected,
      answer: current.answer
    };
    finalizeSessionExercise(session, item, current, {
      correct: accepted,
      aiFeedback
    });
    return;
  }

  const aiFeedback = {
    source: "offline",
    message:
      response?.message ||
      "Le coach IA est indisponible. Évaluation locale appliquée pour cet exercice.",
    answer: current.answer
  };
  finalizeSessionExercise(session, item, current, {
    correct: false,
    aiFeedback
  });
}

async function runSessionFreeEvaluation(session, item, current) {
  current.evaluating = true;
  current.aiFeedback = null;
  pauseSessionTimer(session);
  refreshView();

  let response;
  try {
    response = await correctWriting({
      settings: appState.settings,
      track: session.trackId,
      level: item.cefr || TRACKS[session.trackId].startCefr,
      prompt: `${item.instruction || ""}\n${item.prompt || ""}`.trim(),
      answer: current.answer
    });
  } catch {
    response = {
      ok: false,
      code: "NETWORK",
      message:
        "Le coach IA est injoignable. Corrigé indicatif appliqué pour cet exercice."
    };
  } finally {
    resumeSessionTimer(session);
  }

  if (
    appState.session !== session ||
    session.current !== current ||
    current.submitted ||
    session.finished
  ) {
    return;
  }

  if (response && response.ok && response.data) {
    const accepted = response.data.senseValid === true;
    const aiFeedback = {
      source: "ai",
      accepted,
      explanationFr: response.data.explanationFr,
      corrected: response.data.corrected,
      answer: current.answer
    };
    const gap = response.data.gap
      ? {
          category: response.data.gap.category,
          label: response.data.gap.label,
          source: "ai"
        }
      : null;
    finalizeSessionExercise(session, item, current, {
      correct: accepted,
      aiFeedback,
      gap
    });
    return;
  }

  const aiFeedback = {
    source: "offline",
    message:
      response?.message ||
      "Le coach IA est indisponible. Corrigé indicatif appliqué pour cet exercice.",
    modelAnswer: item.modelAnswer || "",
    answer: current.answer
  };
  finalizeSessionExercise(session, item, current, {
    correct: false,
    aiFeedback
  });
}

function validateCurrentExercise() {
  const session = appState.session;
  if (!session || session.finished) return;
  const item = session.items[session.index];
  const current = session.current;
  if (!item || !current || current.submitted || current.evaluating) return;

  if (item.type === "reading") {
    if (!Number.isInteger(current.answer)) {
      showToast("Choisis une réponse avant de valider.");
      return;
    }
  } else if (item.type === "order") {
    const tokenByUid = new Map(current.pool.map((token) => [token.uid, token]));
    current.answer = current.ordered.map(
      (uid) => tokenByUid.get(uid)?.text || ""
    );
    const expectedLength = Array.isArray(item.tokens) ? item.tokens.length : 0;
    if (current.ordered.length !== expectedLength) {
      showToast("Utilise tous les mots pour former la phrase.");
      return;
    }
  } else if (item.type === "cloze") {
    const input = document.getElementById("cloze-answer-input");
    if (input) current.answer = input.value;
    if (!String(current.answer || "").trim()) {
      showToast("Écris le mot manquant avant de valider.");
      return;
    }
    const localCorrect = isItemCorrect(item, current.answer);
    // Mode Coach IA intégral : une variante non listée localement est
    // évaluée automatiquement en contexte par l'IA.
    if (!localCorrect && isApiConfigured(appState.settings)) {
      runSessionClozeEvaluation(session, item, current);
      return;
    }
    finalizeSessionExercise(session, item, current, { correct: localCorrect });
    return;
  } else if (item.type === "free") {
    const input = document.getElementById("free-answer-input");
    if (input) current.answer = input.value;
    if (!String(current.answer || "").trim()) {
      showToast("Écris ta réponse avant de valider.");
      return;
    }
    if (isApiConfigured(appState.settings)) {
      runSessionFreeEvaluation(session, item, current);
      return;
    }
    finalizeSessionExercise(session, item, current, {
      correct: false,
      aiFeedback: {
        source: "offline",
        message:
          "Aucune clé API active : le corrigé indicatif s’affiche pour cet exercice.",
        modelAnswer: item.modelAnswer || ""
      }
    });
    return;
  } else {
    return;
  }

  finalizeSessionExercise(session, item, current, {
    correct: isItemCorrect(item, current.answer)
  });
}

function handleRating(rating) {
  const session = appState.session;
  if (!session || session.finished) return;
  const item = session.items[session.index];
  const current = session.current;
  if (!item || !current || !current.submitted || current.evaluating) return;

  applyRating(getTrackProgress(session.trackId), item.id, {
    rating,
    correct: current.correct,
    now: Date.now()
  });
  persistProgress();

  if (session.index + 1 >= session.items.length) {
    finishSession("completed");
    return;
  }
  session.index += 1;
  session.current = createCurrentExercise(session.items[session.index]);
  refreshView();
}

function finishSession(reason = "completed") {
  const session = appState.session;
  if (!session || session.finished) return;
  clearSessionTimer();
  const elapsed = Math.min(
    SESSION_DURATION_SEC,
    Math.max(0, SESSION_DURATION_SEC - Math.max(0, session.remainingSec))
  );
  session.elapsedSec = elapsed;
  session.finished = true;
  session.endReason = reason;

  if (session.doneCount > 0) {
    recordSession(getTrackProgress(session.trackId), {
      durationSec: elapsed,
      exercises: session.doneCount,
      correct: session.correctCount,
      mode: "session"
    });
    persistProgress();
  }
  announce("Session terminée.");
  if (appState.view === "session") refreshView();
}

async function handleStopSession() {
  const session = appState.session;
  if (!session || session.finished) return;
  if (session.doneCount === 0) {
    finishSession("manual");
    return;
  }
  const confirmed = await confirmDialog({
    title: "Terminer la session ?",
    message: "Les exercices déjà validés seront enregistrés dans ta progression.",
    confirmLabel: "Terminer",
    cancelLabel: "Continuer"
  });
  if (confirmed) finishSession("manual");
}

function buildSessionSummary(trackId, session) {
  const track = TRACKS[trackId];
  const accuracy =
    session.doneCount > 0
      ? Math.round((session.correctCount / session.doneCount) * 100)
      : 0;
  const streak = getTrackProgress(trackId)?.stats?.streak?.current || 0;
  const stats = [
    { label: "Exercices validés", value: String(session.doneCount) },
    { label: "Bonnes réponses", value: String(session.correctCount) },
    {
      label: "Précision",
      value: session.doneCount > 0 ? `${accuracy} %` : "—"
    },
    { label: "Durée", value: formatDuration(session.elapsedSec) }
  ];

  return h(
    "section",
    { class: "card view" },
    h(
      "div",
      { class: "view__header" },
      h(
        "p",
        { class: "eyebrow" },
        session.endReason === "timeout" ? "Temps écoulé" : "Bilan de session"
      ),
      h(
        "h1",
        { class: "view__title" },
        session.endReason === "timeout" ? "Les 5 minutes sont écoulées !" : "Session terminée !"
      ),
      h(
        "p",
        { class: "lead" },
        session.doneCount > 0
          ? `Beau travail sur ton parcours ${track.label}. Ta série actuelle est de ${streak} jour${streak > 1 ? "s" : ""}.`
          : "Aucun exercice validé pendant cette session. Tu peux en relancer une quand tu veux."
      )
    ),
    h(
      "div",
      { class: "summary-grid" },
      stats.map((stat) =>
        h(
          "div",
          { class: "stat-card" },
          h("span", { class: "stat-card__value" }, stat.value),
          h("span", { class: "stat-card__label" }, stat.label)
        )
      )
    ),
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn--primary",
          onClick: () => {
            stopSession();
            appState.pendingSession = null;
            refreshView();
          }
        },
        "Nouvelle session"
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--secondary",
          onClick: () => go("erreurs")
        },
        "Réviser mes erreurs"
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--secondary",
          onClick: () => go("ecriture")
        },
        "Défi d’écriture"
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--ghost",
          onClick: () => go("accueil")
        },
        "Retour à l’accueil"
      )
    )
  );
}

/* --------------------------------------------------------------------------
   Vue "Mes erreurs" : révision des erreurs enregistrées
   -------------------------------------------------------------------------- */

function buildErrorsView() {
  const trackId = getActiveTrackId() || "en";
  const track = TRACKS[trackId];
  const trackProgress = getTrackProgress(trackId);
  const errors = Array.isArray(trackProgress.errors) ? [...trackProgress.errors] : [];

  const header = h(
    "div",
    { class: "view__header" },
    h("p", { class: "eyebrow" }, `Parcours ${track.label}`),
    h("h1", { class: "view__title" }, "Mes erreurs"),
    h(
      "p",
      { class: "lead" },
      "Révise tes erreurs passées pour transformer tes lacunes en acquis."
    ),
    h(
      "div",
      { class: "cluster", role: "group", "aria-label": "Choix du parcours" },
      Object.keys(TRACKS).map((id) =>
        h(
          "button",
          {
            type: "button",
            class: `btn btn--sm ${id === trackId ? "btn--primary" : "btn--secondary"}`,
            "aria-pressed": id === trackId ? "true" : "false",
            onClick: () => {
              appState.progress.activeTrack = id;
              persistProgress();
              refreshView();
            }
          },
          TRACKS[id].label
        )
      ),
      badge(track.locale, `badge--${trackId}`)
    )
  );

  if (errors.length === 0) {
    return h(
      "div",
      { class: "stack stack--lg" },
      header,
      h(
        "section",
        { class: "card view" },
        h("h2", { class: "card__title" }, "Aucune erreur enregistrée"),
        h(
          "p",
          { class: "lead" },
          "C'est excellent ! Continue tes sessions pour consolider tes acquis."
        ),
        h(
          "button",
          { type: "button", class: "btn btn--primary", onClick: () => go("session") },
          "Lancer une session"
        )
      )
    );
  }

  // Construire la file de révision via buildErrorReviewQueue (session.js)
  const reviewQueue = buildErrorReviewQueue(trackId, trackProgress, { limit: 10 });

  const errorItems = reviewQueue.map(({ item, error }, index) => {
    const isReviewed = error.reviewed === true;
    const errorTypeLabel = TYPE_LABELS[item.type] || item.type;
    const gapCategoryLabel = getGapCategoryLabel(error.gapCategory || "autre");

    const handleMarkReviewed = () => {
      const trackProgress = getTrackProgress(trackId);
      if (!trackProgress || !Array.isArray(trackProgress.errors)) return;
      const target = trackProgress.errors.find(
        (e) => e.id === error.id
      );
      if (target) {
        target.reviewed = true;
        persistProgress();
        refreshView();
      }
    };

    const handleRetry = () => {
      // Lancer une mini-session ciblée sur cet exercice.
      // Utilise la copie complète de l'exercice original (originalItem) stockée
      // dans l'entrée d'erreur pour conserver le type technique et les options/mots.
      const replayItem = error.originalItem || item;
      const miniSession = {
        trackId,
        queue: [{ item: replayItem, error }],
        message: `Révision : ${errorTypeLabel} — ${gapCategoryLabel}`
      };
      appState.pendingSession = miniSession;
      go("session");
    };

    return h(
      "article",
      { class: `error-card${isReviewed ? " is-reviewed" : ""}` },
      h(
        "div",
        { class: "error-card__header" },
        h(
          "div",
          { class: "cluster cluster--between" },
          h(
            "div",
            { class: "cluster" },
            badge(errorTypeLabel),
            badge(gapCategoryLabel, "badge--category"),
            badge(sourceLabel(error.source), "badge--source"),
            badge(item.cefr || "", "badge--cefr")
          ),
          isReviewed
            ? badge("Révisé", "badge--success")
            : h(
                "button",
                {
                  type: "button",
                  class: "btn btn--sm btn--secondary",
                  onClick: handleMarkReviewed
                },
                "Marquer révisé"
              )
        ),
        h(
          "p",
          { class: "error-card__theme" },
          item.theme || "Sans thème"
        )
      ),
      h("div", { class: "error-card__body" }),
      h(
        "div",
        { class: "error-card__comparison" },
        h(
          "div",
          { class: "error-card__user" },
          h("span", { class: "error-card__label" }, "Ta réponse :"),
          h("span", { class: "error-card__value" }, error.userAnswer || "—")
        ),
        h(
          "div",
          { class: "error-card__correct" },
          h("span", { class: "error-card__label" }, "Réponse attendue :"),
          h("span", { class: "error-card__value" }, error.correctAnswer || "—")
        )
      ),
      error.correction
        ? h(
            "div",
            { class: "error-card__correction" },
            h("span", { class: "error-card__label" }, "Correction / Explication :"),
            h("span", null, error.correction)
          )
        : null,
      h(
        "div",
        { class: "error-card__actions" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn--primary btn--sm",
            onClick: handleRetry
          },
          "Réessayer cet exercice"
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--secondary btn--sm",
            onClick: () => requestErrorExplanation(error, item, trackId)
          },
          "🤔 Explication IA"
        )
      ),
      appState.errorExplanations[error.id]
        ? h(
            "div",
            { class: "error-card__explanation" },
            h(
              "span",
              { class: "error-card__label" },
              "Explication :"
            ),
            h("p", { class: "error-item__text" }, appState.errorExplanations[error.id])
          )
        : null
    );
  });

  return h(
    "div",
    { class: "stack stack--lg" },
    header,
    h("div", { class: "error-list" }, ...errorItems)
  );
}

async function requestErrorExplanation(error, item, trackId) {
  if (!isApiConfigured(appState.settings)) {
    showToast("Configure une clé API dans les réglages pour l'explication IA.", "error");
    return;
  }
  // Find the error card element and show loading
  const card = document.querySelector(".error-card:has(.error-card__actions)");
  if (card) {
    const btn = card.querySelector(".btn--secondary");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Analyse en cours...";
    }
  }

  try {
    const { evaluateAnswer } = await import("./api.js");
    const trackProgress = getTrackProgress(trackId);
    const level = trackProgress?.onboarding?.reading?.cefr || TRACKS[trackId].startCefr;

    const response = await evaluateAnswer({
      settings: appState.settings,
      track: trackId,
      level,
      mode: "explanation",
      userAnswer: error.userAnswer,
      correctAnswer: error.correctAnswer,
      exerciseType: item.type,
      exerciseTheme: item.theme,
      gapCategory: error.gapCategory
    });

    if (response.ok && response.data) {
      const explanation =
        response.data.explanationFr || response.data.explanation || "Analyse non disponible.";
      // Stocker l'explication pour l'afficher directement sous le bouton dans la carte.
      appState.errorExplanations[error.id] = explanation;
      refreshView();
      showToast(explanation, "info", 10000);
    } else {
      showToast("Impossible d'obtenir l'explication : " + (response.message || "erreur inconnue"), "error");
    }
  } catch (err) {
    showToast("Erreur de connexion au coach IA : " + String(err), "error");
  } finally {
    if (card) {
      const btn = card.querySelector(".btn--secondary");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "🤔 Explication IA";
      }
    }
  }
}

/**
 * Demande une explication en français de l'erreur sur l'exercice en cours.
 * S'appuie sur le Coach IA si configuré, sinon restitue l'explication locale.
 */
async function requestExerciseExplanation(item, current, trackId) {
  if (!isApiConfigured(appState.settings)) {
    showToast(
      current.aiFeedback?.explanationFr ||
        item.explanation ||
        "Aucune explication disponible sans clé API.",
      "info",
      8000
    );
    return;
  }
  const card = document.getElementById("exercise-feedback");
  let btn = null;
  if (card) {
    btn = card.querySelector(".btn--secondary");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Recherche de l'explication…";
    }
  }

  try {
    const { evaluateAnswer } = await import("./api.js");
    const trackProgress = getTrackProgress(trackId);
    const level =
      trackProgress?.onboarding?.reading?.cefr || TRACKS[trackId].startCefr;
    const response = await evaluateAnswer({
      settings: appState.settings,
      track: trackId,
      level,
      mode: "explanation",
      userAnswer:
        current.answer != null
          ? Array.isArray(current.answer)
            ? current.answer.join(" ")
            : String(current.answer)
          : "",
      correctAnswer: exerciseCorrectAnswer(item),
      exerciseType: item.type,
      exerciseTheme: item.theme,
      gapCategory: item.gapCategory
    });

    if (response.ok && response.data) {
      const explanation =
        response.data.explanationFr ||
        response.data.explanation ||
        "Analyse non disponible.";
      showToast(explanation, "info", 10000);
    } else {
      showToast(
        "Impossible d'obtenir l'explication : " +
          (response.message || "erreur inconnue"),
        "error"
      );
    }
  } catch (err) {
    showToast("Erreur de connexion au coach IA : " + String(err), "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "🇫🇷 Explication en français";
    }
  }
}

/* --------------------------------------------------------------------------
   Défis d'écriture : 2 sujets, correction IA et repli hors-ligne
   -------------------------------------------------------------------------- */

function ensureWritingState(trackId) {
  if (!appState.writing || appState.writing.trackId !== trackId) {
    const trackProgress = getTrackProgress(trackId);
    const prompts = pickWritingPrompts(trackId, trackProgress, 2, {
      offset: Array.isArray(trackProgress?.history) ? trackProgress.history.length : 0
    });
    appState.writing = {
      trackId,
      prompts,
      index: 0,
      entries: prompts.map(() => ({
        answer: "",
        loading: false,
        result: null,
        showModel: false
      }))
    };
  }
  return appState.writing;
}

function buildWritingView() {
  const trackId = getActiveTrackId();
  if (!trackId) {
    return h(
      "section",
      { class: "card view" },
      h(
        "div",
        { class: "view__header" },
        h("p", { class: "eyebrow" }, "Défis d’écriture"),
        h("h1", { class: "view__title" }, "Choisis ton parcours"),
        h(
          "p",
          { class: "lead" },
          "Les défis d’écriture sont propres à chaque langue. Sélectionne le parcours à entraîner."
        )
      ),
      h(
        "div",
        { class: "cluster" },
        Object.keys(TRACKS).map((id) =>
          h(
            "button",
            {
              type: "button",
              class: "btn btn--primary",
              onClick: () => {
                appState.progress.activeTrack = id;
                persistProgress();
                appState.writing = null;
                refreshView();
              }
            },
            `Écrire en ${TRACKS[id].label}`
          )
        )
      )
    );
  }

  const track = TRACKS[trackId];
  const state = ensureWritingState(trackId);
  if (!Array.isArray(state.prompts) || state.prompts.length === 0) {
    return h(
      "section",
      { class: "card view" },
      h("h1", { class: "view__title" }, "Aucun sujet d’écriture disponible"),
      h(
        "p",
        { class: "lead" },
        "La banque locale ne propose pas de sujet pour ce parcours."
      ),
      h(
        "button",
        { type: "button", class: "btn btn--primary", onClick: () => go("accueil") },
        "Retour à l’accueil"
      )
    );
  }

  if (state.index < 0 || state.index >= state.prompts.length) state.index = 0;
  const prompt = state.prompts[state.index];
  const entry = state.entries[state.index];
  const apiReady = isApiConfigured(appState.settings);

  const selector =
    state.prompts.length > 1
      ? h(
          "div",
          { class: "cluster", role: "group", "aria-label": "Choix du sujet" },
          state.prompts.map((candidate, index) =>
            h(
              "button",
              {
                type: "button",
                class: `btn btn--sm ${index === state.index ? "btn--primary" : "btn--secondary"}`,
                "aria-pressed": index === state.index ? "true" : "false",
                onClick: () => {
                  state.index = index;
                  refreshView();
                }
              },
              `Sujet ${index + 1} · ${candidate.theme || "écriture"}`
            )
          )
        )
      : null;

  const promptCard = h(
    "section",
    { class: "writing-prompt stack stack--sm" },
    h(
      "div",
      { class: "cluster" },
      badge(`Sujet ${state.index + 1}`, "badge--info"),
      badge(prompt.theme || "Écriture"),
      badge(prompt.cefr || track.startCefr, "badge--cefr")
    ),
    prompt.instruction
      ? h("p", { class: "exercise__instruction" }, prompt.instruction)
      : null,
    h("p", { class: "writing-prompt__text" }, prompt.prompt || "")
  );

  const textarea = h("textarea", {
    id: "writing-answer-input",
    class: "textarea",
    rows: "6",
    maxlength: "2000",
    placeholder: trackId === "pt"
      ? "Escreva sua resposta em português brasileiro…"
      : "Write your answer in English…",
    disabled: entry.loading,
    value: entry.answer,
    "aria-describedby": "writing-answer-hint",
    onInput: (event) => {
      entry.answer = event.target.value;
    }
  });

  const field = h(
    "div",
    { class: "field" },
    h("label", { class: "field__label", htmlFor: "writing-answer-input" }, "Ta réponse"),
    textarea,
    h(
      "p",
      { class: "field__hint", id: "writing-answer-hint" },
      trackId === "pt"
        ? "Écris en portugais brésilien (pt-BR) uniquement. La correction IA peut prendre quelques secondes."
        : "Écris en anglais (en-US). La correction IA peut prendre quelques secondes."
    )
  );

  const actions = h(
    "div",
    { class: "form-actions" },
    h(
      "button",
      {
        type: "button",
        class: "btn btn--primary",
        disabled: entry.loading,
        onClick: handleWritingCorrect
      },
      entry.loading
        ? h(
            "span",
            { class: "loading" },
            h("span", { class: "spinner", "aria-hidden": "true" }),
            "Correction en cours…"
          )
        : entry.result
          ? "Corriger à nouveau"
          : "Corriger avec le coach IA"
    ),
    entry.result?.mode === "offline"
      ? null
      : h(
          "button",
          {
            type: "button",
            class: "btn btn--secondary",
            disabled: entry.loading,
            onClick: () => {
              entry.showModel = !entry.showModel;
              refreshView();
            }
          },
          entry.showModel ? "Masquer le corrigé indicatif" : "Afficher le corrigé indicatif"
        )
  );

  const resultBlocks = [];
  if (entry.result?.mode === "ai") {
    const data = entry.result.data;
    resultBlocks.push(
      h(
        "article",
        {
          class: "ai-card",
          id: "writing-result",
          tabindex: "-1",
          role: "status"
        },
        h(
          "div",
          { class: "cluster cluster--between" },
          h("p", { class: "ai-card__label" }, "Correction du coach IA"),
          badge(
            data.senseValid ? "Sens compris" : "À reformuler",
            data.senseValid ? "badge--success" : "badge--warning"
          )
        ),
        h("p", { class: "ai-card__label" }, "Version corrigée"),
        h("p", { class: "ai-card__corrected" }, data.corrected || ""),
        h("p", { class: "ai-card__label" }, "Explication"),
        h("p", null, data.explanationFr || ""),
        data.gap
          ? h(
              "div",
              { class: "cluster" },
              badge(getGapCategoryLabel(data.gap.category)),
              h("span", { class: "small muted" }, data.gap.label || "")
            )
          : null
      )
    );
  } else if (entry.result?.mode === "offline") {
    resultBlocks.push(
      h(
        "article",
        {
          class: "ai-card ai-card--offline",
          id: "writing-result",
          tabindex: "-1",
          role: "status"
        },
        h(
          "div",
          { class: "cluster cluster--between" },
          h("p", { class: "ai-card__label" }, "Mode hors-ligne"),
          badge("Corrigé indicatif", "badge--warning")
        ),
        h(
          "div",
          { class: "banner banner--warning" },
          h("p", null, entry.result.message)
        ),
        h("p", { class: "ai-card__label" }, "Corrigé indicatif"),
        h("p", { class: "ai-card__corrected" }, prompt.modelAnswer || ""),
        buildKeyPoints(prompt.keyPoints)
      )
    );
  }

  if (
    entry.showModel &&
    entry.result?.mode !== "offline"
  ) {
    resultBlocks.push(
      h(
        "article",
        { class: "ai-card ai-card--offline" },
        h(
          "div",
          { class: "cluster cluster--between" },
          h("p", { class: "ai-card__label" }, "Corrigé indicatif hors-ligne"),
          badge(prompt.cefr || track.startCefr, "badge--cefr")
        ),
        h("p", { class: "ai-card__corrected" }, prompt.modelAnswer || ""),
        buildKeyPoints(prompt.keyPoints)
      )
    );
  }

  return h(
    "section",
    { class: "card view" },
    h(
      "div",
      { class: "view__header" },
      h(
        "div",
        { class: "cluster cluster--between" },
        h("p", { class: "eyebrow" }, `Défi d’écriture · ${track.label}`),
        apiReady
          ? badge("Coach IA prêt", "badge--success")
          : badge("Coach IA non configuré", "badge--info")
      ),
      h("h1", { class: "view__title" }, "Exprime-toi en quelques phrases"),
      h(
        "p",
        { class: "lead" },
        "Deux sujets adaptés à ton niveau. Le coach IA corrige ta réponse de façon structurée ; sans connexion ou sans clé API, le corrigé indicatif hors-ligne prend le relais."
      )
    ),
    selector,
    promptCard,
    field,
    actions,
    ...resultBlocks
  );
}

function buildKeyPoints(keyPoints) {
  if (!Array.isArray(keyPoints) || keyPoints.length === 0) return null;
  return h(
    "div",
    { class: "stack stack--sm" },
    h("p", { class: "ai-card__label" }, "Points clés"),
    h(
      "ul",
      { class: "list" },
      keyPoints.map((point) =>
        h(
          "li",
          { class: "list__item list__item--muted" },
          h("span", { class: "small" }, point)
        )
      )
    )
  );
}

async function handleWritingCorrect() {
  const trackId = getActiveTrackId();
  if (!trackId) return;
  const state = ensureWritingState(trackId);
  const prompt = state.prompts[state.index];
  const entry = state.entries[state.index];
  if (!prompt || !entry || entry.loading) return;

  const input = document.getElementById("writing-answer-input");
  const answer = String(input ? input.value : entry.answer || "").trim();
  entry.answer = answer;
  if (!answer) {
    showToast("Écris d’abord une réponse avant de demander la correction.", "error");
    if (input) input.focus();
    return;
  }

  entry.loading = true;
  entry.result = null;
  refreshView();

  const trackProgress = getTrackProgress(trackId);
  const level =
    trackProgress?.onboarding?.writing?.cefr || TRACKS[trackId].startCefr;
  const startedAt = Date.now();
  let response;
  try {
    response = await correctWriting({
      settings: appState.settings,
      track: trackId,
      level,
      prompt: prompt.prompt,
      answer
    });
  } catch {
    response = {
      ok: false,
      code: "NETWORK",
      message:
        "Le coach IA est injoignable. Le corrigé indicatif hors-ligne prend le relais."
    };
  }

  // Si l'utilisateur a quitté la vue pendant l'appel, on ignore la réponse.
  if (appState.writing !== state) return;

  entry.loading = false;
  if (response && response.ok && response.data) {
    const data = response.data;
    entry.result = { mode: "ai", data };
    if (data.gap) {
      addGap(trackProgress, {
        category: data.gap.category,
        label: data.gap.label,
        source: "ai",
        now: Date.now()
      });
    }
    recordSession(trackProgress, {
      durationSec: Math.min(3600, Math.round((Date.now() - startedAt) / 1000)),
      exercises: 1,
      correct: data.senseValid ? 1 : 0,
      mode: "writing"
    });
    persistProgress();
    announce("Correction du coach IA reçue.");
  } else {
    entry.result = {
      mode: "offline",
      message:
        response?.message ||
        "Le coach IA est indisponible. Le corrigé indicatif hors-ligne prend le relais."
    };
    announce("Mode hors-ligne : corrigé indicatif affiché.");
  }

  if (parseRoute() === "ecriture" && appState.writing === state) {
    refreshView({ focus: "#writing-result" });
  }
}

/* --------------------------------------------------------------------------
   Tableau de bord : progression, lacunes, blocages et génération ciblée
   -------------------------------------------------------------------------- */

function buildProgressView() {
  const trackId = getActiveTrackId() || "en";
  const track = TRACKS[trackId];
  const trackProgress = getTrackProgress(trackId);
  const stats = trackProgress.stats || {
    streak: { current: 0, best: 0, lastDate: null },
    totalExercises: 0,
    totalCorrect: 0
  };
  const onboarding = trackProgress.onboarding;
  const mastered = countMasteredItems(trackProgress);
  const gaps = getTopGaps(trackProgress, 6);
  const blocking = getBlockingItems(trackProgress, 5);
  const strengths = getStrengths(trackProgress);
  const history = Array.isArray(trackProgress.history)
    ? [...trackProgress.history].reverse().slice(0, 10)
    : [];
  const accuracy =
    stats.totalExercises > 0
      ? Math.round((stats.totalCorrect / stats.totalExercises) * 100)
      : null;

  const header = h(
    "div",
    { class: "view__header" },
    h("p", { class: "eyebrow" }, "Ma progression"),
    h("h1", { class: "view__title" }, "Tableau de bord"),
    h(
      "p",
      { class: "lead" },
      "Les deux parcours restent indépendants : sélectionne la langue à consulter."
    ),
    h(
      "div",
      { class: "cluster", role: "group", "aria-label": "Choix du parcours" },
      Object.keys(TRACKS).map((id) =>
        h(
          "button",
          {
            type: "button",
            class: `btn btn--sm ${id === trackId ? "btn--primary" : "btn--secondary"}`,
            "aria-pressed": id === trackId ? "true" : "false",
            onClick: () => {
              appState.progress.activeTrack = id;
              persistProgress();
              refreshView();
            }
          },
          TRACKS[id].label
        )
      ),
      badge(track.locale, `badge--${trackId}`)
    )
  );

  const statGrid = h(
    "div",
    { class: "stat-grid" },
    h(
      "div",
      { class: "stat-card" },
      h("span", { class: "stat-card__value" }, `${stats.streak.current} j`),
      h("span", { class: "stat-card__label" }, "Série actuelle")
    ),
    h(
      "div",
      { class: "stat-card" },
      h("span", { class: "stat-card__value" }, String(stats.totalExercises)),
      h("span", { class: "stat-card__label" }, "Exercices validés")
    ),
    h(
      "div",
      { class: "stat-card" },
      h(
        "span",
        { class: "stat-card__value" },
        accuracy === null ? "—" : `${accuracy} %`
      ),
      h("span", { class: "stat-card__label" }, "Taux de réussite")
    ),
    h(
      "div",
      { class: "stat-card" },
      h("span", { class: "stat-card__value" }, String(mastered)),
      h("span", { class: "stat-card__label" }, "Exercices maîtrisés")
    )
  );

  const levelsCard = h(
    "section",
    { class: "card stack" },
    h("h2", { class: "card__title" }, "Niveaux estimés"),
    onboarding?.done
      ? h(
          "div",
          { class: "levels-result" },
          ["reading", "writing"].map((dimension) => {
            const profile = onboarding[dimension];
            return h(
              "div",
              { class: "level-result" },
              h("span", { class: "level-result__label" }, DIMENSION_LABELS[dimension]),
              h("span", { class: "level-result__value" }, profile?.cefr || "—"),
              h(
                "span",
                { class: "small muted" },
                profile ? `${profile.score} % au diagnostic` : "Non évalué"
              )
            );
          })
        )
      : h(
          "div",
          { class: "empty-state stack stack--sm" },
          h("p", null, "Le diagnostic n’a pas encore été réalisé pour ce parcours."),
          h(
            "button",
            {
              type: "button",
              class: "btn btn--primary",
              onClick: () => go("onboarding")
            },
            "Faire le diagnostic"
          )
        )
  );

  const strengthsCard = h(
    "section",
    { class: "card stack" },
    h("h2", { class: "card__title" }, "Points forts"),
    strengths.length > 0
      ? h(
          "ul",
          { class: "list" },
          strengths.map((strength) =>
            h(
              "li",
              { class: "list__item list__item--muted" },
              h("span", { class: "list__item-title" }, strength.label),
              badge(strength.detail, "badge--success")
            )
          )
        )
      : h(
          "p",
          { class: "muted small" },
          "Tes points forts apparaîtront au fil des exercices et des corrections."
        )
  );

  const maxGapCount = Math.max(
    1,
    ...gaps.map((gap) => Number(gap.count) || 0)
  );
  const gapsCard = h(
    "section",
    { class: "card stack" },
    h("h2", { class: "card__title" }, "Lacunes prioritaires"),
    gaps.length > 0
      ? h(
          "ul",
          { class: "gap-list" },
          gaps.map((gap) => {
            const count = Math.max(1, Number(gap.count) || 0);
            return h(
              "li",
              { class: "gap-item" },
              h(
                "div",
                { class: "gap-item__top" },
                h("span", { class: "gap-item__label" }, gap.label),
                h(
                  "span",
                  { class: "gap-item__count" },
                  `${count}× · ${getGapCategoryLabel(gap.category)}`
                )
              ),
              h(
                "div",
                { class: "gap-bar", "aria-hidden": "true" },
                h("div", {
                  class: "gap-bar__fill",
                  style: { width: `${Math.round((count / maxGapCount) * 100)}%` }
                })
              )
            );
          })
        )
      : h(
          "p",
          { class: "muted small" },
          "Aucune lacune enregistrée : continue tes sessions et tes défis d’écriture."
        )
  );

  const blockingCard = h(
    "section",
    { class: "card stack" },
    h("h2", { class: "card__title" }, "Points de blocage"),
    h(
      "p",
      { class: "small muted" },
      "Un exercice devient prioritaire lorsqu’il dépasse 3 échecs."
    ),
    blocking.length > 0
      ? h(
          "ul",
          { class: "list" },
          blocking.map((entry) => {
            const item = findItem(trackId, trackProgress, entry.itemId);
            const title = item
              ? `${TYPE_LABELS[item.type] || "Exercice"} · ${item.theme || item.cefr || ""}`
              : entry.itemId;
            return h(
              "li",
              { class: "list__item" },
              h(
                "div",
                { class: "stack stack--sm" },
                h("p", { class: "list__item-title" }, title),
                h(
                  "p",
                  { class: "list__item-meta" },
                  `${entry.failCount} échecs · SRS niveau ${entry.level}`
                )
              ),
              badge("Blocage", "badge--danger")
            );
          })
        )
      : h(
          "p",
          { class: "muted small" },
          "Aucun point de blocage pour l’instant. Beau travail !"
        )
  );

  const gapsPreview = gaps
    .slice(0, 3)
    .map((gap) => gap.label)
    .join(", ");

  const aiCard = h(
    "section",
    { class: "card card--accent stack" },
    h(
      "div",
      { class: "view__header" },
      h("p", { class: "eyebrow" }, "Coach IA optionnel"),
      h("h2", { class: "card__title" }, "Générer 5 exercices sur mes lacunes"),
      h(
        "p",
        { class: "card__subtitle" },
        "L’IA crée 5 exercices ciblés sur tes lacunes et ton niveau. Sans clé API, en cas d’erreur ou de limite de requêtes, 5 exercices locaux ciblés prennent automatiquement le relais."
      )
    ),
    h(
      "p",
      { class: "small muted" },
      gaps.length > 0
        ? `Lacunes ciblées : ${gapsPreview}${gaps.length > 3 ? "…" : ""}.`
        : "Aucune lacune enregistrée : l’IA proposera des exercices variés du niveau cible."
    ),
    h(
      "div",
      { class: "cluster" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn--primary",
          disabled: appState.generating,
          onClick: handleGenerateExercises
        },
        appState.generating
          ? h(
              "span",
              { class: "loading" },
              h("span", { class: "spinner", "aria-hidden": "true" }),
              "Génération en cours…"
            )
          : "Générer 5 exercices sur mes lacunes"
      ),
      isApiConfigured(appState.settings)
        ? badge("Coach IA prêt", "badge--success")
        : badge("Mode hors-ligne", "badge--info")
    )
  );

  const historyCard = h(
    "section",
    { class: "card stack" },
    h("h2", { class: "card__title" }, "Historique récent"),
    history.length > 0
      ? h(
          "ul",
          { class: "list" },
          history.map((entry) =>
            h(
              "li",
              { class: "list__item list__item--muted" },
              h(
                "div",
                { class: "stack stack--sm" },
                h(
                  "p",
                  { class: "list__item-title" },
                  `${formatDateFr(entry.date)} · ${MODE_LABELS[entry.mode] || entry.mode}`
                ),
                h(
                  "p",
                  { class: "list__item-meta" },
                  `${entry.exercises} exercice${entry.exercises > 1 ? "s" : ""} · ${formatDuration(entry.durationSec)}`
                )
              ),
              badge(
                `${entry.correct}/${entry.exercises}`,
                entry.exercises > 0 && entry.correct === entry.exercises
                  ? "badge--success"
                  : ""
              )
            )
          )
        )
      : h(
          "p",
          { class: "muted small" },
          "Aucune session enregistrée pour l’instant."
        )
  );

  return h(
    "div",
    { class: "stack stack--lg" },
    header,
    !isStorageAvailable()
      ? h(
          "div",
          { class: "banner banner--warning" },
          h(
            "p",
            null,
            "Le stockage local est indisponible : la progression restera en mémoire pour cet onglet."
          )
        )
      : null,
    statGrid,
    h("div", { class: "grid grid--2" }, levelsCard, strengthsCard),
    h("div", { class: "grid grid--wide" }, gapsCard, blockingCard),
    aiCard,
    historyCard
  );
}

async function handleGenerateExercises() {
  if (appState.generating) return;
  const trackId = getActiveTrackId() || "en";
  if (!appState.progress.activeTrack) {
    appState.progress.activeTrack = trackId;
    persistProgress();
  }
  const track = TRACKS[trackId];
  const trackProgress = getTrackProgress(trackId);

  appState.generationToken += 1;
  const token = appState.generationToken;
  appState.generating = true;
  appState.generationOrigin = "progres";
  refreshView();

  const level =
    trackProgress?.onboarding?.reading?.cefr || track.startCefr;
  const gaps = getTopGaps(trackProgress, 8);
  let queue = [];
  let message = "";

  // Abandonne proprement si l'utilisateur a changé de vue ou de parcours.
  const isStaleRequest = () =>
    appState.generationToken !== token ||
    parseRoute() !== "progres" ||
    getActiveTrackId() !== trackId;
  const abandonIfStale = () => {
    if (!isStaleRequest()) return false;
    if (appState.generationToken === token) {
      appState.generating = false;
      appState.generationOrigin = null;
      if (parseRoute() === "progres") refreshView();
    }
    return true;
  };

  try {
    const result = await generateExercises({
      settings: appState.settings,
      track: trackId,
      level,
      gaps,
      count: 5
    });

    if (abandonIfStale()) return;

    if (result.ok && Array.isArray(result.exercises) && result.exercises.length > 0) {
      const added = [];
      for (const rawExercise of result.exercises) {
        const clean = sanitizeCustomExercise(rawExercise, trackId);
        if (!clean) continue;
        if (
          added.some((entry) => entry.id === clean.id) ||
          trackProgress.customExercises.some((entry) => entry.id === clean.id)
        ) {
          continue;
        }
        added.push(clean);
      }

      if (added.length > 0) {
        trackProgress.customExercises = [
          ...trackProgress.customExercises,
          ...added
        ].slice(-50);
        persistProgress();
        queue = added;
        message = `${added.length} exercice${added.length > 1 ? "s" : ""} IA ciblé${added.length > 1 ? "s" : ""} ajouté${added.length > 1 ? "s" : ""} à ta banque.`;
      } else {
        queue = buildGapExercises(trackId, trackProgress, { count: 5 });
        message =
          "Les exercices IA n’étaient pas exploitables : 5 exercices locaux ciblés prennent le relais.";
      }
    } else {
      const reason = result?.message || "Le coach IA est indisponible.";
      queue = buildGapExercises(trackId, trackProgress, { count: 5 });
      message = `${reason} 5 exercices locaux ciblés prennent le relais.`;
    }
  } catch {
    if (abandonIfStale()) return;
    queue = buildGapExercises(trackId, trackProgress, { count: 5 });
    message =
      "Le coach IA est injoignable : 5 exercices locaux ciblés prennent le relais.";
  }

  appState.generating = false;
  appState.generationOrigin = null;
  if (isStaleRequest()) return;

  if (!Array.isArray(queue) || queue.length === 0) {
    refreshView();
    showToast("Aucun exercice ciblé n’est disponible pour le moment.", "error");
    return;
  }
  appState.lastGenerated = { trackId, count: queue.length };
  launchSessionWith(queue, message);
}

/**
 * Session 100 % Coach IA lancée depuis l'accueil : envoie le profil complet
 * (niveaux CECRL, lacunes, blocages, dernières erreurs) et demande 6 exercices
 * personnalisés couvrant compréhension, remise en ordre, texte à trous et
 * expression libre. En cas d'échec API (429, hors-ligne…), 6 exercices locaux
 * ciblés prennent automatiquement le relais.
 */
async function handleGenerateCoachSession() {
  if (appState.generating) return;
  const trackId = getActiveTrackId();
  if (!trackId) {
    showToast("Choisis d’abord un parcours.", "error");
    return;
  }
  if (!isApiConfigured(appState.settings)) {
    showToast(
      "Configure ta clé API dans les réglages pour activer le Coach IA intégral.",
      "error"
    );
    return;
  }

  const track = TRACKS[trackId];
  const trackProgress = getTrackProgress(trackId);
  const seenSentences = getSeenSentences(trackId);
  appState.generationToken += 1;
  const token = appState.generationToken;
  appState.generating = true;
  appState.generationOrigin = "accueil";
  refreshView();

  const profile = buildLearnerProfile(trackId, trackProgress);
  const level = profile.levels?.reading || track.startCefr;
  let queue = [];
  let message = "";

  const isStaleRequest = () =>
    appState.generationToken !== token ||
    parseRoute() !== "accueil" ||
    getActiveTrackId() !== trackId;
  const abandonIfStale = () => {
    if (!isStaleRequest()) return false;
    if (appState.generationToken === token) {
      appState.generating = false;
      appState.generationOrigin = null;
      if (parseRoute() === "accueil") refreshView();
    }
    return true;
  };

  try {
    const result = await generateExercises({
      settings: appState.settings,
      track: trackId,
      level,
      gaps: profile.gaps,
      count: 6,
      profile,
      requiredTypes: ["reading", "order", "cloze", "free"],
      exactCount: true,
      seenSentences
    });

    if (abandonIfStale()) return;

    const rawExercises =
      result && result.ok && Array.isArray(result.exercises)
        ? result.exercises.slice(0, 6)
        : [];
    // L'IA peut renvoyer 4 à 6 exercices valides pour une session demandée à 6.
    if (rawExercises.length >= 4) {
      const added = [];
      for (const rawExercise of rawExercises) {
        const clean = sanitizeCustomExercise(rawExercise, trackId);
        if (!clean) continue;
        if (
          added.some((entry) => entry.id === clean.id) ||
          trackProgress.customExercises.some((entry) => entry.id === clean.id)
        ) {
          continue;
        }
        added.push(clean);
      }

      if (added.length >= 4) {
        trackProgress.customExercises = [
          ...trackProgress.customExercises,
          ...added
        ].slice(-50);
        persistProgress();
        // Enregistrer les phrases générées pour éviter les répétitions à la prochaine session.
        for (const ex of added) {
          if (ex.audioText) addSeenSentence(trackId, ex.audioText);
          else if (ex.sentence) addSeenSentence(trackId, ex.sentence);
          else if (ex.text) addSeenSentence(trackId, ex.text);
        }
        queue = added;
        message =
          added.length === 6
            ? "6 exercices IA personnalisés générés pour tes lacunes : compréhension, remise en ordre, texte à trous et expression libre."
            : `${added.length} exercices IA personnalisés générés pour tes lacunes.`;
      } else {
        queue = buildGapExercises(trackId, trackProgress, { count: 6 });
        message =
          "Les exercices IA n’étaient pas tous exploitables : 6 exercices locaux ciblés prennent le relais.";
        showToast(
          "Génération IA incomplète : repli sur la banque locale. Vérifie ta clé API ou réessaie plus tard.",
          "warning"
        );
      }
    } else {
      const reason = result?.message || "Le coach IA est indisponible.";
      queue = buildGapExercises(trackId, trackProgress, { count: 6 });
      message = `${reason} 6 exercices locaux ciblés prennent le relais.`;
      showToast(
        "Échec de la génération IA (" +
          reason +
          ") : repli sur les exercices locaux.",
        "warning"
      );
    }
  } catch {
    if (abandonIfStale()) return;
    queue = buildGapExercises(trackId, trackProgress, { count: 6 });
    message =
      "Le coach IA est injoignable : 6 exercices locaux ciblés prennent le relais.";
    showToast(
      "Le coach IA est injoignable : repli sur les exercices locaux.",
      "warning"
    );
  }

  appState.generating = false;
  appState.generationOrigin = null;
  if (isStaleRequest()) return;

  if (!Array.isArray(queue) || queue.length === 0) {
    refreshView();
    showToast("Aucun exercice ciblé n’est disponible pour le moment.", "error");
    return;
  }
  appState.lastGenerated = { trackId, count: queue.length, mode: "coach" };
  launchSessionWith(queue, message);
}

/* --------------------------------------------------------------------------
   Réglages : API, synthèse vocale, export / import et réinitialisation
   -------------------------------------------------------------------------- */

function buildSettingsView() {
  const settings = appState.settings;
  const api = settings.api;
  const prefs = settings.prefs;
  const apiReady = isApiConfigured(settings);

  const keyInput = h("input", {
    id: "settings-api-key",
    class: "input",
    type: "password",
    value: api.apiKey,
    placeholder: "Saisis ta clé API (vide = mode hors-ligne)",
    autocomplete: "off",
    spellcheck: "false",
    "aria-describedby": "settings-api-key-hint"
  });

  const toggleKeyButton = h(
    "button",
    {
      type: "button",
      class: "btn btn--secondary",
      onClick: () => {
        const input = document.getElementById("settings-api-key");
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        toggleKeyButton.textContent = show ? "Masquer" : "Afficher";
      }
    },
    "Afficher"
  );

  const providerSelect = h(
    "select",
    {
      id: "settings-provider",
      class: "input",
      onChange: (event) => {
        const key = event.target.value;
        if (!key || !KNOWN_PROVIDERS[key]) return;
        const provider = KNOWN_PROVIDERS[key];
        const baseUrlInput = document.getElementById("settings-base-url");
        const modelInput = document.getElementById("settings-model");
        if (baseUrlInput) baseUrlInput.value = provider.baseUrl;
        if (modelInput) modelInput.value = provider.model;
      }
    },
    h("option", { value: "", disabled: true, selected: true }, "Choisir un fournisseur (pré-remplit l'URL et le modèle)"),
    ...Object.entries(KNOWN_PROVIDERS).map(([key, provider]) =>
      h("option", { value: key }, `${provider.name} (${provider.model})`)
    )
  );

  const fieldProvider = h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "field__label", htmlFor: "settings-provider" },
      "Fournisseur IA"
    ),
    providerSelect,
    h(
      "p",
      { class: "field__hint" },
      "Sélectionnez un fournisseur pour pré-remplir l'URL de base et le modèle. Vous pouvez aussi les modifier manuellement."
    )
  );

  const fieldBaseUrl = h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "field__label", htmlFor: "settings-base-url" },
      "URL de base de l’API"
    ),
    h("input", {
      id: "settings-base-url",
      class: "input",
      type: "url",
      value: api.baseUrl,
      placeholder: DEFAULT_BASE_URL,
      autocomplete: "off",
      spellcheck: "false",
      "aria-describedby": "settings-base-url-hint"
    }),
    h(
      "p",
      { class: "field__hint", id: "settings-base-url-hint" },
      "OpenRouter, Mistral ou tout service compatible OpenAI. HTTP n’est accepté qu’en local."
    )
  );

  const fieldModel = h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "field__label", htmlFor: "settings-model" },
      "Modèle"
    ),
    h("input", {
      id: "settings-model",
      class: "input",
      type: "text",
      value: api.model,
      placeholder: DEFAULT_MODEL,
      autocomplete: "off",
      spellcheck: "false",
      "aria-describedby": "settings-model-hint"
    }),
    h(
      "p",
      { class: "field__hint", id: "settings-model-hint" },
      `Valeur par défaut : ${DEFAULT_MODEL}.`
    )
  );

  const fieldKey = h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "field__label", htmlFor: "settings-api-key" },
      "Clé API"
    ),
    h("div", { class: "input-group" }, keyInput, toggleKeyButton),
    h(
      "p",
      { class: "field__hint", id: "settings-api-key-hint" },
      "Stockée uniquement dans le localStorage de ce navigateur. Elle n’est jamais incluse dans l’export de progression ni écrite dans le code."
    )
  );

  const voiceCheckbox = h("input", {
    id: "settings-voice-enabled",
    type: "checkbox",
    checked: prefs.voiceEnabled === true
  });

  const ttsRateSelect = h(
    "select",
    {
      id: "settings-tts-rate",
      class: "input",
      value: String(prefs.ttsRate ?? 1.0)
    },
    h("option", { value: "0.75" }, "0.75× (lent)"),
    h("option", { value: "1.0" }, "1× (normal)"),
    h("option", { value: "1.25" }, "1.25× (rapide)")
  );

  const fieldTtsRate = h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "field__label", htmlFor: "settings-tts-rate" },
      "Vitesse de lecture (TTS)"
    ),
    ttsRateSelect,
    h(
      "p",
      { class: "field__hint" },
      "Ajuste la vitesse de la synthèse vocale pour les exercices audio."
    )
  );

  const fieldVoice = h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "cluster", htmlFor: "settings-voice-enabled" },
      voiceCheckbox,
      h("span", { class: "field__label" }, "Activer la synthèse vocale (en-US / pt-BR)")
    ),
    h(
      "p",
      { class: "field__hint" },
      "La voix est forcée dans la langue du parcours : jamais de portugais européen pour le pt-BR."
    )
  );

  const apiForm = h(
    "form",
    {
      class: "card stack",
      novalidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        handleSaveSettings();
      }
    },
    h(
      "div",
      { class: "card__header" },
      h(
        "div",
        { class: "view__header" },
        h("p", { class: "eyebrow" }, "Coach IA optionnel"),
        h("h2", { class: "card__title" }, "Connexion API"),
        h(
          "p",
          { class: "card__subtitle" },
          "Compatible OpenAI : OpenRouter par défaut. Sans clé, l’application reste pleinement utilisable hors-ligne."
        )
      ),
      apiReady ? badge("Coach IA prêt", "badge--success") : badge("Mode hors-ligne", "badge--info")
    ),
    h("div", { class: "form-grid" }, fieldProvider, fieldBaseUrl, fieldModel),
    fieldKey,
    fieldVoice,
    fieldTtsRate,
    h(
      "div",
      { class: "form-actions" },
      h("button", { type: "submit", class: "btn btn--primary" }, "Enregistrer les réglages"),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--secondary",
          onClick: handleResetApiSettings
        },
        "Réinitialiser l’API"
      )
    ),
    h(
      "p",
      { class: "small muted" },
      "Les réglages et la clé API ne sont jamais exportés avec ta progression."
    )
  );

  const fallbackApi = settings.fallbackApi;
  const fallbackReady = isFallbackApiConfigured(settings);

  const fallbackKeyInput = h("input", {
    id: "settings-fallback-api-key",
    class: "input",
    type: "password",
    value: fallbackApi.apiKey,
    placeholder: "Saisis la clé API secondaire (optionnel)",
    autocomplete: "off",
    spellcheck: "false",
    "aria-describedby": "settings-fallback-api-key-hint"
  });

  const toggleFallbackKeyButton = h(
    "button",
    {
      type: "button",
      class: "btn btn--secondary",
      onClick: () => {
        const input = document.getElementById("settings-fallback-api-key");
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        toggleFallbackKeyButton.textContent = show ? "Masquer" : "Afficher";
      }
    },
    "Afficher"
  );

  const fallbackProviderSelect = h(
    "select",
    {
      id: "settings-fallback-provider",
      class: "input",
      onChange: (event) => {
        const key = event.target.value;
        if (!key || !KNOWN_PROVIDERS[key]) return;
        const provider = KNOWN_PROVIDERS[key];
        const baseUrlInput = document.getElementById("settings-fallback-base-url");
        const modelInput = document.getElementById("settings-fallback-model");
        if (baseUrlInput) baseUrlInput.value = provider.baseUrl;
        if (modelInput) modelInput.value = provider.model;
      }
    },
    h("option", { value: "", disabled: true, selected: true }, "Choisir un fournisseur (pré-remplit l'URL et le modèle)"),
    ...Object.entries(KNOWN_PROVIDERS).map(([key, provider]) =>
      h("option", { value: key }, `${provider.name} (${provider.model})`)
    )
  );

  const fieldFallbackProvider = h(
    "div",
    { class: "field" },
    h(
      "label",
      { class: "field__label", htmlFor: "settings-fallback-provider" },
      "Fournisseur IA de secours"
    ),
    fallbackProviderSelect,
    h(
      "p",
      { class: "field__hint" },
      "Sélectionnez un fournisseur pour pré-remplir l'URL de base et le modèle de secours. Vous pouvez aussi les modifier manuellement."
    )
  );

  const fallbackForm = h(
    "form",
    {
      class: "card stack",
      novalidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        handleSaveFallbackSettings();
      }
    },
    h(
      "div",
      { class: "card__header" },
      h(
        "div",
        { class: "view__header" },
        h("p", { class: "eyebrow" }, "Secours automatique"),
        h(
          "h2",
          { class: "card__title" },
          "API de secours automatique (Failover — ex. Mistral)"
        ),
        h(
          "p",
          { class: "card__subtitle" },
          "Relance automatiquement la requête sur cette API si l’API principale échoue (429, timeout, réseau ou erreur serveur). Sans clé secondaire, le mode hors-ligne prend le relais comme avant."
        )
      ),
      fallbackReady
        ? badge("Secours prêt", "badge--success")
        : badge("Secours non configuré", "badge--info")
    ),
    h(
      "div",
      { class: "form-grid" },
      fieldFallbackProvider,
      h(
        "div",
        { class: "field" },
        h(
          "label",
          { class: "field__label", htmlFor: "settings-fallback-base-url" },
          "URL de base de l’API de secours"
        ),
        h("input", {
          id: "settings-fallback-base-url",
          class: "input",
          type: "url",
          value: fallbackApi.baseUrl,
          placeholder: DEFAULT_FALLBACK_BASE_URL,
          autocomplete: "off",
          spellcheck: "false",
          "aria-describedby": "settings-fallback-base-url-hint"
        }),
        h(
          "p",
          { class: "field__hint", id: "settings-fallback-base-url-hint" },
          "Exemple : Mistral, Groq ou tout service compatible OpenAI. HTTP n’est accepté qu’en local."
        )
      ),
      h(
        "div",
        { class: "field" },
        h(
          "label",
          { class: "field__label", htmlFor: "settings-fallback-model" },
          "Modèle de secours"
        ),
        h("input", {
          id: "settings-fallback-model",
          class: "input",
          type: "text",
          value: fallbackApi.model,
          placeholder: DEFAULT_FALLBACK_MODEL,
          autocomplete: "off",
          spellcheck: "false",
          "aria-describedby": "settings-fallback-model-hint"
        }),
        h(
          "p",
          { class: "field__hint", id: "settings-fallback-model-hint" },
          `Valeur par défaut : ${DEFAULT_FALLBACK_MODEL}.`
        )
      )
    ),
    h(
      "div",
      { class: "field" },
      h(
        "label",
        { class: "field__label", htmlFor: "settings-fallback-api-key" },
        "Clé API secondaire"
      ),
      h("div", { class: "input-group" }, fallbackKeyInput, toggleFallbackKeyButton),
      h(
        "p",
        { class: "field__hint", id: "settings-fallback-api-key-hint" },
        "Stockée uniquement dans le localStorage de ce navigateur. Elle n’est jamais incluse dans l’export de progression ni écrite dans le code."
      )
    ),
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        { type: "submit", class: "btn btn--primary" },
        "Enregistrer l’API de secours"
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--secondary",
          onClick: handleResetFallbackApiSettings
        },
        "Réinitialiser le secours"
      )
    ),
    h(
      "p",
      { class: "small muted" },
      "Les clés API principale et secondaire restent strictement dans ce navigateur et ne sont jamais exportées avec ta progression."
    )
  );

  const backupCard = h(
    "section",
    { class: "card stack" },
    h(
      "div",
      { class: "view__header" },
      h("p", { class: "eyebrow" }, "Portabilité"),
      h("h2", { class: "card__title" }, "Exporter / Importer ma progression (.json)"),
      h(
        "p",
        { class: "card__subtitle" },
        "Transfère facilement ton profil, tes statistiques et tes lacunes d’un appareil à l’autre. La clé API et les réglages ne sont jamais inclus."
      )
    ),
    h(
      "div",
      { class: "cluster" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn--primary",
          onClick: handleExportProgress
        },
        "Exporter ma progression (.json)"
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn--secondary",
          onClick: () => {
            const input = document.getElementById("settings-import-file");
            if (input) {
              input.value = "";
              input.click();
            }
          }
        },
        "Importer ma progression (.json)"
      ),
      h("input", {
        id: "settings-import-file",
        type: "file",
        accept: ".json,application/json",
        hidden: true,
        onChange: handleImportFileInput
      })
    ),
    h(
      "p",
      { class: "small muted" },
      "L’import remplace la progression actuelle après confirmation. Les deux parcours (anglais et portugais brésilien) sont concernés."
    )
  );

  const dangerCard = h(
    "section",
    { class: "card stack" },
    h("h2", { class: "card__title" }, "Zone sensible"),
    h(
      "p",
      { class: "small muted" },
      "Efface toute la progression des deux parcours (profils, statistiques, historique, lacunes et exercices IA personnalisés). Les réglages et la clé API sont conservés."
    ),
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn--danger",
          onClick: handleResetProgress
        },
        "Réinitialiser ma progression"
      )
    )
  );

  return h(
    "div",
    { class: "stack stack--lg" },
    h(
      "div",
      { class: "view__header" },
      h("p", { class: "eyebrow" }, "Réglages"),
      h("h1", { class: "view__title" }, "Paramètres de l’application"),
      h(
        "p",
        { class: "lead" },
        "Configure ton accès au coach IA, la synthèse vocale et la sauvegarde de ta progression."
      )
    ),
    !isStorageAvailable()
      ? h(
          "div",
          { class: "banner banner--warning" },
          h(
            "p",
            null,
            "Le stockage local est indisponible : les réglages et la progression resteront en mémoire pour cet onglet."
          )
        )
      : null,
    apiForm,
    fallbackForm,
    backupCard,
    dangerCard
  );
}

function handleSaveSettings() {
  const baseUrlInput = document.getElementById("settings-base-url");
  const modelInput = document.getElementById("settings-model");
  const keyInput = document.getElementById("settings-api-key");
  const voiceInput = document.getElementById("settings-voice-enabled");
  const ttsRateInput = document.getElementById("settings-tts-rate");

  const rawBaseUrl = baseUrlInput
    ? baseUrlInput.value.trim()
    : appState.settings.api.baseUrl;
  const rawModel = modelInput
    ? modelInput.value.trim()
    : appState.settings.api.model;
  const rawKey = keyInput
    ? keyInput.value.trim()
    : appState.settings.api.apiKey;
  const voiceEnabled = voiceInput
    ? voiceInput.checked === true
    : appState.settings.prefs.voiceEnabled;
  const ttsRate = ttsRateInput
    ? parseFloat(ttsRateInput.value) || 1.0
    : appState.settings.prefs.ttsRate || 1.0;

  const normalized = persistSettings({
    api: { baseUrl: rawBaseUrl, model: rawModel, apiKey: rawKey },
    prefs: { voiceEnabled, ttsRate }
  });
  refreshView();

  const cleanedRaw = rawBaseUrl.replace(/\/+$/, "");
  if (rawBaseUrl && normalized.api.baseUrl !== cleanedRaw) {
    showToast(
      "URL de base invalide : la valeur par défaut a été restaurée. Réglages enregistrés.",
      "error"
    );
  } else {
    showToast("Réglages enregistrés.", "success");
  }
}

async function handleResetApiSettings() {
  const confirmed = await confirmDialog({
    title: "Réinitialiser les réglages API ?",
    message:
      "L’URL de base, le modèle et la clé API seront remis à leurs valeurs par défaut. La clé API sera effacée de ce navigateur.",
    confirmLabel: "Réinitialiser",
    cancelLabel: "Annuler",
    danger: true
  });
  if (!confirmed) return;
  persistSettings({
    api: {
      baseUrl: DEFAULT_BASE_URL,
      model: DEFAULT_MODEL,
      apiKey: ""
    }
  });
  refreshView();
  showToast("Réglages API réinitialisés.", "success");
}

function handleSaveFallbackSettings() {
  const baseUrlInput = document.getElementById("settings-fallback-base-url");
  const modelInput = document.getElementById("settings-fallback-model");
  const keyInput = document.getElementById("settings-fallback-api-key");

  const rawBaseUrl = baseUrlInput
    ? baseUrlInput.value.trim()
    : appState.settings.fallbackApi.baseUrl;
  const rawModel = modelInput
    ? modelInput.value.trim()
    : appState.settings.fallbackApi.model;
  const rawKey = keyInput
    ? keyInput.value.trim()
    : appState.settings.fallbackApi.apiKey;

  const normalized = persistSettings({
    fallbackApi: { baseUrl: rawBaseUrl, model: rawModel, apiKey: rawKey }
  });
  refreshView();

  const cleanedRaw = rawBaseUrl.replace(/\/+$/, "");
  if (rawBaseUrl && normalized.fallbackApi.baseUrl !== cleanedRaw) {
    showToast(
      "URL de l’API de secours invalide : la valeur par défaut a été restaurée. Réglages enregistrés.",
      "error"
    );
  } else if (!normalized.fallbackApi.apiKey) {
    showToast(
      "API de secours enregistrée (clé vide : bascule automatique désactivée).",
      "success"
    );
  } else {
    showToast("API de secours enregistrée.", "success");
  }
}

async function handleResetFallbackApiSettings() {
  const confirmed = await confirmDialog({
    title: "Réinitialiser l’API de secours ?",
    message:
      "L’URL, le modèle et la clé de l’API secondaire seront remis à leurs valeurs par défaut. La clé secondaire sera effacée de ce navigateur.",
    confirmLabel: "Réinitialiser",
    cancelLabel: "Annuler",
    danger: true
  });
  if (!confirmed) return;
  persistSettings({
    fallbackApi: {
      baseUrl: DEFAULT_FALLBACK_BASE_URL,
      model: DEFAULT_FALLBACK_MODEL,
      apiKey: ""
    }
  });
  refreshView();
  showToast("Réglages de l’API de secours réinitialisés.", "success");
}

function handleExportProgress() {
  try {
    const json = buildExportString(appState.progress);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = h("a", {
      href: url,
      download: `coach-langues-progression-${toDateKey(new Date())}.json`
    });
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast("Export de la progression téléchargé (sans clé API).", "success");
  } catch {
    showToast("Impossible de générer le fichier d’export sur cet appareil.", "error");
  }
}

async function handleImportFileInput(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;

  if (file.size > 2 * 1024 * 1024) {
    showToast("Fichier trop volumineux (2 Mo maximum).", "error");
    return;
  }

  let text;
  try {
    text = await file.text();
  } catch {
    showToast("Impossible de lire ce fichier.", "error");
    return;
  }

  const validation = validateImport(text);
  if (!validation.ok) {
    showToast(validation.error || "Fichier d’import invalide.", "error");
    announce("Import refusé : fichier invalide.");
    return;
  }

  const confirmed = await confirmDialog({
    title: "Importer cette progression ?",
    message:
      "Cette action remplacera toute la progression actuellement enregistrée dans ce navigateur (les deux parcours). Tes réglages et ta clé API ne seront pas modifiés.",
    confirmLabel: "Importer",
    cancelLabel: "Annuler",
    danger: true
  });
  if (!confirmed) return;

  const result = importProgress(text);
  if (!result.ok) {
    showToast(result.error || "Import impossible.", "error");
    return;
  }

  appState.progress = result.progress || validation.progress;
  stopSession();
  appState.pendingSession = null;
  appState.onboarding = null;
  appState.writing = null;
  appState.generating = false;
  appState.generationOrigin = null;
  showToast("Progression importée avec succès.", "success");
  if (parseRoute() === "accueil") refreshView();
  else go("accueil");
}

async function handleResetProgress() {
  const confirmed = await confirmDialog({
    title: "Réinitialiser toute la progression ?",
    message:
      "Les deux parcours (anglais et portugais brésilien), les statistiques, l’historique, les lacunes et les exercices IA personnalisés seront effacés. La clé API et les réglages seront conservés.",
    confirmLabel: "Réinitialiser",
    cancelLabel: "Annuler",
    danger: true
  });
  if (!confirmed) return;

  appState.progress = resetProgress();
  stopSession();
  appState.pendingSession = null;
  appState.onboarding = null;
  appState.writing = null;
  appState.generating = false;
  appState.generationOrigin = null;
  refreshView();
  showToast("Progression réinitialisée.", "success");
}

/* --------------------------------------------------------------------------
   Démarrage
   -------------------------------------------------------------------------- */

function initApp() {
  window.addEventListener("hashchange", () => render());
  window.addEventListener("beforeunload", () => {
    if (appState.session) stopSession();
  });
  render();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp, { once: true });
} else {
  initApp();
}
