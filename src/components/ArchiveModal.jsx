import React, { useState } from "react";
import { DailyActivity } from "./DailyActivity";
import { RecurringTasks } from "./RecurringTasks";
import { normalizeRepeat } from "../utils/recurringTasks";
import { ArchiveRestore, CheckSquare, Clock3, RotateCcw, Flag } from "lucide-react";
import { Modal } from "./Modal";
import { CARD_GROUPS } from "../constants/groups";
import { formatDueDate } from "../utils/dueDates";
import { archivedTaskLoggedSeconds, groupArchivedCardsByDay } from "../utils/archiveGroups";

const formatStopwatch = (seconds) => {
  const total = Math.max(0, Math.floor(seconds || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
};

const formatDate = (timestamp) => typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > 0
  ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp))
  : null;

function ArchivedTask({ card, onRestore, palette, isDark }) {
  const groupColors = card.group
    ? CARD_GROUPS[card.group]?.colors?.[isDark ? "dark" : "light"]
    : null;
  const subtasks = card.subtasks || [];
  const completedSubtasks = subtasks.filter((subtask) => subtask.completed).length;
  const loggedSeconds = archivedTaskLoggedSeconds(card);
  const hasStopwatch = Boolean(card.stopwatch || subtasks.some((subtask) => subtask.stopwatch));

  return (
    <article
      className="flex items-start gap-3 rounded-xl border p-3 shadow-sm"
      style={{
        backgroundColor: groupColors?.cardBg || palette.card,
        borderColor: groupColors?.cardBorder || palette.border,
      }}
    >
      <div className="min-w-0 flex-1">
        <h4 className="break-words text-sm font-semibold" style={{ color: groupColors?.cardText || palette.text }}>
          {card.flagged && <Flag aria-label="Important" className="mr-1 inline h-3.5 w-3.5" fill="currentColor" />}
          {card.title || "Untitled"}
        </h4>
        <p className="mt-1 text-xs" style={{ color: groupColors?.cardSubtext || palette.subtext }}>
          {formatDate(card.completedAt) ? <>Completed <time dateTime={new Date(card.completedAt).toISOString()}>{formatDate(card.completedAt)}</time></> : "Completion date unavailable"}
        </p>
        {formatDate(card.archivedAt) && <p className="mt-0.5 text-xs" style={{ color: groupColors?.cardSubtext || palette.subtext }}>Archived <time dateTime={new Date(card.archivedAt).toISOString()}>{formatDate(card.archivedAt)}</time></p>}
        {card.dueDate && <p className="mt-0.5 text-xs" style={{ color: groupColors?.cardSubtext || palette.subtext }}>{formatDueDate(card)}</p>}
        {card.notes ? (
          <p className="mt-1 whitespace-pre-wrap break-words text-xs" style={{ color: groupColors?.cardSubtext || palette.subtext }}>
            {card.notes}
          </p>
        ) : null}
        {(subtasks.length > 0 || card.durationSec > 0 || hasStopwatch) ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: groupColors?.cardSubtext || palette.subtext }}>
            {subtasks.length > 0 ? (
              <span className="inline-flex items-center gap-1">
                <CheckSquare className="h-3.5 w-3.5" />
                {completedSubtasks}/{subtasks.length}
              </span>
            ) : null}
            {card.durationSec > 0 ? (
              <span className="inline-flex items-center gap-1">
                <Clock3 className="h-3.5 w-3.5" />
                {formatStopwatch(card.durationSec)} planned
              </span>
            ) : null}
            {hasStopwatch ? (
              <span className="inline-flex items-center gap-1">
                <RotateCcw className="h-3.5 w-3.5" />
                {formatStopwatch(loggedSeconds)} total stopwatch time
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onRestore}
        title={`Restore ${card.title || "task"} to Done`}
        aria-label={`Restore ${card.title || "task"} to Done`}
        className="interactive-button flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
        style={{ borderColor: palette.border, color: palette.text }}
      >
        <ArchiveRestore className="h-4 w-4" />
        <span>Restore</span>
      </button>
    </article>
  );
}

export function ArchiveModal({ archivedCards, activeCards = [], onRestore, onRepeatChange, onLogWork, onEditWork, onClose, palette, isDark }) {
  const [view, setView] = useState("activity");
  const completedCards = archivedCards.filter((card) => !card.activityOnly);
  const archiveGroups = groupArchivedCardsByDay(completedCards);
  const repeating = [...activeCards, ...completedCards].filter((card) => normalizeRepeat(card.recurrence));
  return (
    <Modal title="Archive & activity" onClose={onClose} palette={palette}>
      <div className="mb-4 flex gap-2" aria-label="Archive view">
        {[['activity', 'Daily activity'], ['completed', `Completed tasks (${completedCards.length})`], ['repeats', `Repeats (${repeating.length})`]].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}
            className="interactive-button flex-1 rounded-lg border px-2 py-2 text-sm"
            style={{ borderColor: view === id ? palette.subtext : palette.border, backgroundColor: view === id ? palette.card : 'transparent', color: palette.text, fontWeight: view === id ? 600 : 400 }}>{label}</button>
        ))}
      </div>
      {view === "activity" ? <DailyActivity cards={[...activeCards, ...archivedCards]} palette={palette} onLogWork={onLogWork} onEditWork={onEditWork} /> : view === "repeats" ? <RecurringTasks cards={repeating} onChange={onRepeatChange} palette={palette} /> : completedCards.length ? (
        <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
          {archiveGroups.map((group) => (
            <section key={group.key} aria-label={`${group.label}: ${group.cards.length} ${group.cards.length === 1 ? "task" : "tasks"} completed, ${formatStopwatch(group.loggedSeconds)} total task time`}>
              <div className="mb-2 flex items-center gap-2" style={{ color: palette.subtext }}>
                <div aria-hidden="true" className="h-px min-w-2 flex-1" style={{ backgroundColor: palette.border }} />
                <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-1.5 text-center text-xs">
                  <h4 className="font-semibold">{group.label}</h4>
                  <span aria-hidden="true">·</span>
                  <span>{group.cards.length} {group.cards.length === 1 ? "task" : "tasks"} completed</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatStopwatch(group.loggedSeconds)} total task time</span>
                </div>
                <div aria-hidden="true" className="h-px min-w-2 flex-1" style={{ backgroundColor: palette.border }} />
              </div>
              <div className="space-y-2">
                {group.cards.map((card) => (
                  <ArchivedTask
                    key={card.id}
                    card={card}
                    onRestore={() => onRestore(card.id)}
                    palette={palette}
                    isDark={isDark}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-sm" style={{ color: palette.subtext }}>
          Archived tasks will appear here.
        </p>
      )}
    </Modal>
  );
}
