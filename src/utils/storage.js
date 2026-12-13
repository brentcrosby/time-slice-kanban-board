import { DEFAULT_SOUND, MAX_SEGMENT_SEC, MIN_SEGMENT_SEC, SOUND_KEY, STORAGE_KEY, THEME_KEY } from "../constants";
import { CARD_CONTROLS } from "../constants/cardControls";

const GLOBAL_TIMER_KEY = "tasky:global-timer";
const GLOBAL_TIMER_PRESETS_KEY = "tasky:global-timer-presets";
const DEFAULT_GLOBAL_TIMER = { durationSec: 600, remainingMs: 600_000, endsAt: null };

export const isGlobalTimerDuration = (seconds) =>
  Number.isInteger(seconds) && seconds >= MIN_SEGMENT_SEC && seconds <= MAX_SEGMENT_SEC;

export function loadGlobalTimer() {
  try {
    const timer = JSON.parse(localStorage.getItem(GLOBAL_TIMER_KEY));
    if (timer && isGlobalTimerDuration(timer.durationSec)
      && Number.isFinite(timer.remainingMs) && timer.remainingMs >= 0 && timer.remainingMs <= timer.durationSec * 1000
      && (timer.endsAt === null || (Number.isFinite(timer.endsAt) && timer.endsAt > 0))) return timer;
  } catch { /* Fall back to the default duration. */ }
  return DEFAULT_GLOBAL_TIMER;
}

export function saveGlobalTimer(timer) {
  try { localStorage.setItem(GLOBAL_TIMER_KEY, JSON.stringify(timer)); }
  catch { /* The timer still works for this session. */ }
}

export function loadGlobalTimerPresets() {
  try {
    const presets = JSON.parse(localStorage.getItem(GLOBAL_TIMER_PRESETS_KEY));
    if (Array.isArray(presets)) return presets.filter((preset) =>
      typeof preset?.id === "string" && typeof preset.name === "string" && preset.name.trim() && isGlobalTimerDuration(preset.durationSec));
  } catch { /* Start with an empty list if storage is unavailable. */ }
  return [];
}

export function saveGlobalTimerPresets(presets) {
  try { localStorage.setItem(GLOBAL_TIMER_PRESETS_KEY, JSON.stringify(presets)); }
  catch { /* Presets are still available for this session. */ }
}

export function loadPinnedControls() {
  try {
    const saved = JSON.parse(localStorage.getItem("tasky:pinned-controls"));
    return Array.isArray(saved) ? CARD_CONTROLS.filter(({ id }) => saved.includes(id)).map(({ id }) => id) : ["stopwatch"];
  } catch { return ["stopwatch"]; }
}

export function savePinnedControls(controls) {
  try { localStorage.setItem("tasky:pinned-controls", JSON.stringify(controls)); }
  catch { /* Preferences still work for this session. */ }
}

const SUBTASK_STOPWATCH_BUTTON_KEY = "tasky:subtask-stopwatch-button";

export function loadSubtaskStopwatchButton() {
  try { return localStorage.getItem(SUBTASK_STOPWATCH_BUTTON_KEY) !== "false"; }
  catch { return true; }
}

export function saveSubtaskStopwatchButton(visible) {
  try { localStorage.setItem(SUBTASK_STOPWATCH_BUTTON_KEY, String(visible)); }
  catch { /* Preferences still work for this session. */ }
}

const AUTO_START_ON_DROP_KEY = "tasky:auto-start-stopwatch-on-drop";

export function loadAutoStartStopwatchOnDrop() {
  try { return localStorage.getItem(AUTO_START_ON_DROP_KEY) === "true"; }
  catch { return false; }
}

export function saveAutoStartStopwatchOnDrop(enabled) {
  try { localStorage.setItem(AUTO_START_ON_DROP_KEY, String(enabled)); }
  catch { /* Preferences still work for this session. */ }
}

const SYNC_BASELINE_KEY = "kanban-timer-board:sync-baseline:v1";

const AUTO_ARCHIVE_DONE_KEY = "tasky:auto-archive-done";

export function loadAutoArchiveDone() {
  try { return localStorage.getItem(AUTO_ARCHIVE_DONE_KEY) !== "false"; }
  catch { return true; }
}

export function saveAutoArchiveDone(enabled) {
  try { localStorage.setItem(AUTO_ARCHIVE_DONE_KEY, String(enabled)); }
  catch { /* The preference still works for this session. */ }
}

export function loadSyncBaseline(uid) {
  try {
    const saved = JSON.parse(localStorage.getItem(SYNC_BASELINE_KEY));
    return saved?.uid === uid && typeof saved.fingerprint === "string"
      ? { fingerprint: saved.fingerprint, revision: Number.isSafeInteger(saved.revision) ? saved.revision : 0 }
      : null;
  } catch {
    return null;
  }
}

export function saveSyncBaseline(uid, fingerprint, revision = 0) {
  try {
    localStorage.setItem(SYNC_BASELINE_KEY, JSON.stringify({ uid, fingerprint, revision }));
  } catch {
    // Sync still works in memory when browser storage is unavailable.
  }
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore write errors
  }
}

export function clearState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(SYNC_BASELINE_KEY);
  } catch {
    // Ignore storage errors; the in-memory board is still cleared.
  }
}

export const loadTheme = () => {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return ["system", "light", "dark"].includes(saved) ? saved : "system";
  } catch {
    return "system";
  }
};

export const saveTheme = (theme) => {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore write errors
  }
};

export const loadSound = () => {
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    if (!raw) return DEFAULT_SOUND;
    return { ...DEFAULT_SOUND, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SOUND;
  }
};

export const saveSound = (sound) => {
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify(sound));
  } catch {
    // Ignore write errors
  }
};
