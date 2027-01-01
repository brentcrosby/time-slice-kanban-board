import { pauseTask } from "./taskActions.js";

export const isArchivableTask = (card) => !card.isDraft && Boolean(card.title?.trim());

// The action keeps the exact batch of task IDs, so undo and redo do not
// roll back work on any unrelated tasks.
export function archiveDoneNow(board, { ids, archivedAt }) {
  const selected = new Set(ids);
  const completed = board.cardsByCol.done.filter((card) => selected.has(card.id) && isArchivableTask(card));
  if (!completed.length) return board;
  const archivedIds = new Set(completed.map((card) => card.id));
  return { ...board, cardsByCol: { ...board.cardsByCol, done: board.cardsByCol.done.filter((card) => !archivedIds.has(card.id)) },
    archivedCards: [...completed.map((card) => ({ ...pauseTask(card, archivedAt), archivedAt })),
      ...board.archivedCards.filter((card) => !archivedIds.has(card.id))] };
}

export function archivedBatchCards(board, { ids, archivedAt }) {
  const activeIds = new Set(Object.values(board.cardsByCol).flat().map((card) => card.id));
  const archivedById = new Map(board.archivedCards.filter((card) => !card.activityOnly && card.archivedAt === archivedAt && !activeIds.has(card.id))
    .map((card) => [card.id, card]));
  return ids.map((id) => archivedById.get(id)).filter(Boolean);
}

export function undoManualArchive(board, action, now = Date.now()) {
  const restored = archivedBatchCards(board, action);
  if (!restored.length) return board;
  const restoredIds = new Set(restored.map((card) => card.id));
  return { ...board, cardsByCol: { ...board.cardsByCol,
    done: [...restored.map((card) => ({ ...card, archivedAt: null, doneSince: now })), ...board.cardsByCol.done] },
    archivedCards: board.archivedCards.filter((card) => !restoredIds.has(card.id)) };
}

export function nextLocalMidnight(now) {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

// Archive as one board update so sync never sees a task removed from Done
// before its archived copy exists. Dates use the device's local calendar.
export function archiveDoneBeforeToday(board, now = Date.now()) {
  const date = new Date(now);
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const done = [];
  const archived = [];
  let changed = false;
  for (const card of board.cardsByCol.done || []) {
    if (!isArchivableTask(card)) { done.push(card); continue; }
    const dates = [card.completedAt, card.doneSince].filter((value) => Number.isFinite(value) && value > 0);
    const since = dates.length ? Math.max(...dates) : now;
    if (since < today) {
      const midnight = nextLocalMidnight(since);
      archived.push({ ...pauseTask(card, midnight), archivedAt: midnight });
      changed = true;
    } else if (!dates.length) {
      // Undated legacy tasks get their first full day before being archived.
      done.push({ ...card, doneSince: now });
      changed = true;
    } else done.push(card);
  }
  if (!changed) return board;
  const ids = new Set(archived.map((card) => card.id));
  return { ...board, cardsByCol: { ...board.cardsByCol, done },
    archivedCards: [...archived, ...board.archivedCards.filter((card) => !ids.has(card.id))] };
}
