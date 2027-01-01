import test from "node:test";
import assert from "node:assert/strict";
import { archiveDoneBeforeToday } from "../src/utils/dailyArchive.js";
import { nextRepeatAt, setTaskRepeat, spawnRecurringTasks } from "../src/utils/recurringTasks.js";
import { copyTask, moveTasks } from "../src/utils/taskActions.js";
import { dailyActivity } from "../src/utils/workActivity.js";

const time = (year, month, day, hour = 0) => new Date(year, month - 1, day, hour).getTime();
const date = (day, hour = 0) => time(2026, 12, day, hour);
const board = (todo = [], done = [], archivedCards = [], doing = []) => ({ cardsByCol: { todo, doing, done }, archivedCards });
const task = (completedAt = null, frequency = "daily", interval = 1) => setTaskRepeat({
  id: "bible", title: "Read Bible", notes: "Morning reading", group: "g1",
  completedAt, createdAt: date(1), archivedAt: null,
  subtasks: [{ id: "sub", title: "Read", completed: true, stopwatch: { elapsedSec: 120, running: false } }],
  segments: [{ id: "seg", durationSec: 600, remainingSec: 0 }],
  stopwatch: { elapsedSec: 480, running: false },
  flagged: true, autoFlaggedDueDate: "2026-12-01", dueDate: "2026-12-01", dueTime: "09:00", dueTimeExplicit: true,
  workLog: { since: date(1, 8), sessions: [{ clock: "main", start: date(1, 8), end: date(1, 8) + 480000 }] },
}, { frequency, interval });

test("daily recurring tasks spawn once at midnight, with fresh progress and original work history", () => {
  const original = board([], [task(date(1, 9))]);
  assert.equal(spawnRecurringTasks(original, date(1, 23)), original);
  const archived = archiveDoneBeforeToday(original, date(2));
  const next = spawnRecurringTasks(archived, date(2));
  const [fresh] = next.cardsByCol.todo;
  const [past] = next.archivedCards;
  assert.equal(next.cardsByCol.done.length, 0);
  assert.notEqual(fresh.id, past.id);
  assert.equal(fresh.title, past.title);
  assert.equal(fresh.notes, past.notes);
  assert.equal(fresh.group, past.group);
  assert.equal(fresh.dueDate, "2026-12-02");
  assert.equal(fresh.dueTime, "09:00");
  assert.equal(fresh.flagged, false);
  assert.equal(fresh.remainingSec, 600);
  assert.equal(fresh.segments[0].remainingSec, 600);
  assert.notEqual(fresh.segments[0].id, past.segments[0].id);
  assert.equal(fresh.subtasks[0].completed, false);
  assert.equal(fresh.stopwatch.elapsedSec, 0);
  assert.equal(fresh.subtasks[0].stopwatch.elapsedSec, 0);
  assert.equal(fresh.running, false);
  assert.equal(fresh.workLog, undefined);
  assert.deepEqual(past.workLog, original.cardsByCol.done[0].workLog);
  assert.equal(past.stopwatch.elapsedSec, 480);
  assert.equal(past.recurrence, undefined);
  assert.equal(dailyActivity([fresh, past], date(2)).find((day) => day.key === "2026-12-01").seconds, 480);
  assert.equal(spawnRecurringTasks(next, date(5)), next, "unfinished tasks do not duplicate");
  const done = moveTasks(next.cardsByCol, [fresh.id], "done", null, date(5, 11));
  const completedAgain = { ...next, cardsByCol: done };
  const nextDay = spawnRecurringTasks(archiveDoneBeforeToday(completedAgain, date(6)), date(6));
  assert.equal(nextDay.cardsByCol.todo.length, 1);
  assert.equal(nextDay.cardsByCol.todo[0].recurrence.occurrence, 2);
  assert.equal(nextDay.archivedCards.length, 2);
});

test("a manually archived repeat waits for its interval and catches up with only one occurrence", () => {
  const archivedTask = { ...task(date(1, 9), "weekly"), archivedAt: date(1, 12) };
  const original = board([], [], [archivedTask]);
  assert.equal(spawnRecurringTasks(original, date(7, 23)), original);
  const resumed = spawnRecurringTasks(original, date(29));
  assert.equal(resumed.cardsByCol.todo.length, 1);
  assert.equal(resumed.cardsByCol.todo[0].dueDate, "2026-12-08");
  assert.equal(spawnRecurringTasks(resumed, date(30)), resumed);
  assert.equal(spawnRecurringTasks(original, date(29)).cardsByCol.todo[0].id, resumed.cardsByCol.todo[0].id);
});

test("repeating still works with automatic archiving disabled and leaves Done history intact", () => {
  const original = board([], [task(date(1, 9))]);
  const next = spawnRecurringTasks(original, date(2));
  assert.equal(next.cardsByCol.todo.length, 1);
  assert.equal(next.cardsByCol.done.length, 1);
  assert.equal(next.cardsByCol.done[0].recurrence, undefined);
  assert.equal(next.archivedCards.length, 0);
});

test("reopened, deleted, stopped and copied tasks cannot accidentally create a repeat", () => {
  const completed = task(date(1, 9));
  const reopened = moveTasks(board([], [completed]).cardsByCol, ["bible"], "doing", null, date(1, 10));
  const reopenedBoard = { cardsByCol: reopened, archivedCards: [] };
  assert.equal(spawnRecurringTasks(reopenedBoard, date(10)), reopenedBoard);
  const deleted = board([], [], [{ ...completed, activityOnly: true }]);
  assert.equal(spawnRecurringTasks(deleted, date(10)), deleted);
  const disabled = board([], [], [setTaskRepeat({ ...completed, archivedAt: date(1, 10) }, null)]);
  assert.equal(spawnRecurringTasks(disabled, date(10)), disabled);
  assert.equal(copyTask(completed, "todo", "copy").recurrence, undefined);
});

test("schedule intervals follow the local calendar, including weekdays, month end and DST", () => {
  assert.equal(nextRepeatAt(task(date(4, 23), "weekdays")), date(7));
  assert.equal(nextRepeatAt(task(date(4, 23), "daily", 3)), date(7));
  assert.equal(nextRepeatAt(task(date(4, 23), "weekly", 2)), date(18));
  assert.equal(nextRepeatAt(task(time(2026, 1, 31, 12), "monthly")), time(2026, 2, 28));
  const previousTZ = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    const start = time(2026, 3, 8);
    assert.equal(nextRepeatAt(task(start)) - start, 23 * 3600000);
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  }
});

test("editing a pending schedule preserves its series and can cancel it before spawning", () => {
  const archived = { ...task(date(1), "weekly"), archivedAt: date(1, 12) };
  const changed = setTaskRepeat(archived, { frequency: "daily", interval: 2 });
  assert.equal(changed.recurrence.seriesId, archived.recurrence.seriesId);
  assert.equal(nextRepeatAt(changed), date(3));
  assert.equal(spawnRecurringTasks(board([], [], [changed]), date(3)).cardsByCol.todo.length, 1);
  const stopped = board([], [], [setTaskRepeat(changed, null)]);
  assert.equal(spawnRecurringTasks(stopped, date(30)), stopped);
});
