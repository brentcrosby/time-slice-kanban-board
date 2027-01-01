import { localDateKey, DEFAULT_DUE_TIME } from "./dueDates.js";

export const REPEAT_OPTIONS = [
  { value: "daily", label: "Daily", unit: "days" },
  { value: "weekdays", label: "Weekdays (Mon–Fri)" },
  { value: "weekly", label: "Weekly", unit: "weeks" },
  { value: "monthly", label: "Monthly", unit: "months" },
];

export function normalizeRepeat(rule) {
  const option = REPEAT_OPTIONS.find(({ value }) => value === rule?.frequency);
  if (!option) return null;
  const interval = option.unit ? Number(rule.interval ?? 1) : 1;
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 365) return null;
  return { frequency: option.value, interval };
}

export function repeatLabel(rule) {
  const repeat = normalizeRepeat(rule);
  if (!repeat) return "";
  const option = REPEAT_OPTIONS.find(({ value }) => value === repeat.frequency);
  return repeat.interval === 1 ? option.label : `Every ${repeat.interval} ${option.unit}`;
}

export function setTaskRepeat(card, rule, seriesId = card.id) {
  const repeat = normalizeRepeat(rule);
  if (!repeat) {
    if (!card.recurrence) return card;
    const { recurrence: _recurrence, ...rest } = card;
    return rest;
  }
  return { ...card, recurrence: {
    ...repeat,
    seriesId: card.recurrence?.seriesId || seriesId,
    occurrence: card.recurrence?.occurrence ?? 0,
  } };
}

// Schedules use local calendar days rather than 24-hour blocks, including
// DST changes. The next occurrence is calculated after actual completion.
export function nextRepeatAt(card, rule = card.recurrence) {
  const repeat = normalizeRepeat(rule);
  if (!repeat) return null;
  const timestamp = [card.completedAt, card.doneSince, card.archivedAt]
    .find((value) => Number.isFinite(value) && value > 0);
  if (timestamp == null) return null;
  const completed = new Date(timestamp);
  const next = new Date(completed.getFullYear(), completed.getMonth(), completed.getDate());
  if (repeat.frequency === "monthly") {
    const day = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + repeat.interval);
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(day, last));
  } else {
    next.setDate(next.getDate() + repeat.interval * (repeat.frequency === "weekly" ? 7 : 1));
    if (repeat.frequency === "weekdays") {
      while (next.getDay() === 0 || next.getDay() === 6) next.setDate(next.getDate() + 1);
    }
  }
  return next.getTime();
}

export function formatRepeatDate(timestamp) {
  return timestamp == null ? "" : new Intl.DateTimeFormat(undefined, {
    weekday: "short", month: "short", day: "numeric",
    ...(new Date(timestamp).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  }).format(new Date(timestamp));
}

const freshStopwatch = (clock) => clock ? { elapsedSec: 0, running: false, lastStartTs: null } : null;

function freshOccurrence(card, id, recurrence, scheduledAt, now) {
  const segments = (card.segments || []).map(({ durationSec }, index) => ({
    id: `${id}-seg-${index}`, durationSec, remainingSec: durationSec,
  }));
  const durationSec = segments.reduce((total, segment) => total + segment.durationSec, 0);
  return {
    id, title: card.title, notes: card.notes || "", group: card.group || null,
    recurrence, createdAt: now, completedAt: null, archivedAt: null, isDraft: false,
    flagged: Boolean(card.flagged && !card.autoFlaggedDueDate),
    dueDate: card.dueDate ? localDateKey(new Date(scheduledAt)) : null,
    dueTime: card.dueDate ? card.dueTime || DEFAULT_DUE_TIME : null,
    dueTimeExplicit: Boolean(card.dueDate && card.dueTimeExplicit),
    segments, durationSec, remainingSec: durationSec,
    running: false, lastStartTs: null, remainingSecAtStart: segments[0]?.remainingSec ?? 0,
    activeSegmentIndex: 0, overtime: false,
    stopwatch: freshStopwatch(card.stopwatch),
    subtasks: (card.subtasks || []).map((subtask, index) => ({
      id: `${id}-sub-${index}`, title: subtask.title, completed: false,
      stopwatch: freshStopwatch(subtask.stopwatch),
    })),
  };
}

// Only completed occurrences can spawn. Transfer the recurrence to the new
// card atomically, retaining the original card and its logged work. An
// unfinished occurrence can never accumulate a backlog of copies.
export function spawnRecurringTasks(board, now = Date.now()) {
  const ids = new Set([...Object.values(board.cardsByCol).flat(), ...board.archivedCards].map((card) => card.id));
  const fresh = [];
  let changed = false;
  const advance = (card) => {
    if (!card.recurrence || card.activityOnly || card.isDraft || !card.title?.trim()) return card;
    const nextAt = nextRepeatAt(card);
    if (nextAt == null || nextAt > now) return card;
    const { frequency, interval } = normalizeRepeat(card.recurrence);
    const seriesId = card.recurrence.seriesId || card.id;
    const occurrence = (card.recurrence.occurrence ?? 0) + 1;
    const id = `${seriesId}-repeat-${occurrence}`;
    if (!ids.has(id)) {
      fresh.push(freshOccurrence(card, id, { frequency, interval, seriesId, occurrence }, nextAt, now));
      ids.add(id);
    }
    changed = true;
    return setTaskRepeat(card, null);
  };
  const done = (board.cardsByCol.done || []).map(advance);
  const archivedCards = board.archivedCards.map(advance);
  return changed ? { ...board, cardsByCol: {
    ...board.cardsByCol, done, todo: [...fresh, ...(board.cardsByCol.todo || [])],
  }, archivedCards } : board;
}
