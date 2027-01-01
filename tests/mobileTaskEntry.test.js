import test, { before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

// Exercise the actual App and Card handlers, including the pointer -> blur ->
// click ordering that caused task loss on mobile. No Firebase account is used.
const dom = new JSDOM('<!doctype html><div id="root"></div>', {
  url: "http://localhost/", pretendToBeVisual: true,
});
for (const key of ["window", "document", "localStorage", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent"]) {
  globalThis[key] = key === "window" ? dom.window : dom.window[key];
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { act } = React;
let server, App, root;

before(async () => {
  server = await createServer({
    mode: "test", envPrefix: "TASKY_TEST_UNUSED_",
    server: { middlewareMode: true, hmr: false },
  });
  App = (await server.ssrLoadModule("/src/App.jsx")).default;
});
after(async () => { await server?.close(); dom.window.close(); });
beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem("tasky:pinned-controls", JSON.stringify(["stopwatch", "edit"]));
  root = createRoot(document.getElementById("root"));
  await act(async () => root.render(React.createElement(App)));
});
afterEach(async () => { await act(async () => root.unmount()); });

const input = () => document.querySelector('input[aria-label="Edit card title"]');
const cards = () => [...document.querySelectorAll("[data-card-id]")];
const button = (label, scope = document) => [...scope.querySelectorAll("button")]
  .find((node) => (node.getAttribute("aria-label") || node.textContent.trim()) === label);
const savedCards = () => Object.values(JSON.parse(localStorage.getItem("kanban-timer-board:v1")).cardsByCol).flat();
async function tap(node) {
  assert.ok(node, "tap target exists");
  // Browser default focus/blur happens between pointerdown and click, unless
  // the app prevents it to keep the action's target mounted until activation.
  let allowFocus;
  await act(async () => {
    allowFocus = node.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    if (allowFocus) {
      node.focus();
      // Tapping nonfocusable page content dismisses the active mobile input.
      if (document.activeElement !== node && document.activeElement?.matches('input[aria-label="Edit card title"]')) {
        document.activeElement.blur();
      }
    }
  });
  let focusedDuringClick = false;
  let dispatchingClick = false;
  const focus = window.HTMLElement.prototype.focus;
  window.HTMLElement.prototype.focus = function (...args) {
    if (dispatchingClick && this.matches('input[aria-label="Edit card title"]')) focusedDuringClick = true;
    return focus.apply(this, args);
  };
  try {
    await act(async () => {
      dispatchingClick = true;
      try { node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); }
      finally { dispatchingClick = false; }
    });
  } finally {
    window.HTMLElement.prototype.focus = focus;
  }
  return focusedDuringClick;
}
async function type(value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function key(key, options = {}) {
  await act(async () => input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options })));
}
async function add(value = "", column = "doing") {
  const focusedDuringClick = await tap(button("+Add task", document.querySelector(`[data-column-id="${column}"]`)));
  assert.equal(focusedDuringClick, true, "Add task focuses the new input during the tap");
  assert.equal(document.activeElement, input());
  if (value) await type(value);
}

test("the global timer sets, pauses, resumes after reload, and chimes without adding a task", async () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  let chimes = 0;
  window.AudioContext = class {
    state = "running";
    currentTime = 0;
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() {
      return { frequency: { setValueAtTime() {} }, connect: (gain) => gain, start: () => { chimes++; }, stop() {} };
    }
  };
  const open = () => tap(document.querySelector('button[title="Global timer"]'));
  const panel = () => document.querySelector('section[aria-label="Global timer controls"]');
  const display = () => document.querySelector('[data-global-timer-display]').textContent;
  const checkAt = async (offset) => {
    now += offset;
    await act(async () => window.dispatchEvent(new Event("focus")));
  };
  try {
    assert.equal(display(), "10:00");
    await open();
    const field = panel().querySelector("input");
    const enterDuration = async (value) => act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await enterDuration("3s");
    await tap(button("Set", panel()));
    assert.match(panel().querySelector('[role="alert"]').textContent, /5 seconds/);
    await enterDuration("30s");
    await tap(button("Set", panel()));
    assert.equal(display(), "0:30");
    await tap(button("Start", panel()));
    await checkAt(10_000);
    assert.equal(display(), "0:20");
    await tap(button("Pause", panel()));
    await checkAt(50_000);
    assert.equal(display(), "0:20");
    await tap(button("Resume", panel()));
    await act(async () => root.unmount());
    now += 5_000;
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
    assert.equal(display(), "0:15");
    await checkAt(15_000);
    assert.equal(display(), "0:00");
    assert.equal(chimes, 1);
    await checkAt(1000);
    assert.equal(chimes, 1, "checking again does not ring twice");
    await tap(button("Mute chime"));
    await open();
    await tap(button("Reset", panel()));
    assert.equal(display(), "0:30");
    assert.deepEqual(savedCards(), []);
    assert.deepEqual(JSON.parse(localStorage.getItem("kanban-timer-board:v1")).archivedCards, []);
  } finally {
    if (button("Mute chime")) await tap(button("Mute chime"));
    delete window.AudioContext;
    Date.now = realNow;
  }
});

test("global timer presets save the typed duration, quick load, and stay deleted after refresh", async () => {
  const open = () => tap(document.querySelector('button[title="Global timer"]'));
  const panel = () => document.querySelector('section[aria-label="Global timer controls"]');
  const display = () => document.querySelector('[data-global-timer-display]').textContent;
  const enter = async (field, value) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const save = async (duration, name = "") => {
    await enter(panel().querySelector("input"), duration);
    await tap(button("Save preset", panel()));
    await enter(panel().querySelector('input[maxlength="48"]'), name);
    await tap(button("Save", panel()));
  };
  const reload = async () => {
    await act(async () => root.unmount());
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
    await open();
  };
  await open();
  await save("25m", "Focus");
  await save("5:00");
  assert.equal(display(), "10:00", "saving a preset does not replace the current timer");
  await reload();
  await tap(button("Load preset Focus, 25:00", panel()));
  assert.equal(display(), "25:00");
  await tap(button("Start", panel()));
  assert.equal(button("Load preset 5:00, 5:00", panel()).disabled, true);
  await tap(button("Pause", panel()));
  await tap(button("Load preset 5:00, 5:00", panel()));
  assert.equal(display(), "5:00");
  assert.ok(button("Start", panel()), "loading a preset does not start it");
  await tap(button("Delete preset 5:00, 5:00", panel()));
  await reload();
  assert.equal(button("Load preset 5:00, 5:00", panel()), undefined);
  assert.ok(button("Load preset Focus, 25:00", panel()));
  assert.equal(display(), "5:00", "deleting a preset does not change the loaded timer");
});

for (const method of ["Return", "keyboard Done/blur", "Save"]) {
  test(`${method} saves exactly one named task without leaving a blank task behind`, async () => {
    await add("  Make breakfast  ");
    assert.equal(input().getAttribute("enterkeyhint"), "done");
    if (method === "Return") {
      await key("Enter");
      assert.equal(cards().length, 2, "Return opens the next draft");
      assert.equal(document.activeElement, input(), "next draft is focused for typing");
      assert.equal(input().value, "");
    }
    else if (method === "Save") await tap(button("Save"));
    else await act(async () => input().blur());
    await tap(document.querySelector("h1"));
    assert.equal(input(), null);
    assert.equal(cards().length, 1);
    assert.equal(savedCards()[0].title, "Make breakfast");
    assert.equal(savedCards()[0].isDraft, false);
  });
}
test("Return can add several tasks in sequence, then leaving removes only the empty draft", async () => {
  await add("First");
  await key("Enter");
  await type("Second");
  await key("Enter");
  assert.deepEqual(savedCards().map((card) => card.title), ["First", "Second"]);
  assert.equal(document.activeElement, input());
  await tap(document.querySelector("h1"));
  assert.deepEqual(savedCards().map((card) => card.title), ["First", "Second"]);
});
for (const [label, group, column] of [["Red", "g1", "todo"], ["Blue", "g2", "doing"], ["Yellow", "g3", "done"], ["without a group", null, "todo"]]) {
  test(`Add ${label} task focuses immediately and Return keeps its group in ${column}`, async () => {
    const scope = document.querySelector(`[data-column-id="${column}"]`);
    assert.equal(await tap(button("Add task group options", scope)), false);
    assert.equal(button("Add task group options", scope).getAttribute("aria-expanded"), "true");
    assert.deepEqual([...scope.querySelectorAll('[data-add-task-control] [id^="add-task-groups-"] button')].map((node) => node.textContent.trim()), ["No group", "Red", "Blue", "Yellow"]);
    assert.equal(await tap(button(group ? `Add ${label} task` : "Add task without a group", scope)), true);
    assert.equal(document.activeElement, input());
    assert.equal(savedCards().length, 0);
    await type("First");
    await key("Enter");
    assert.equal(document.activeElement, input());
    await type("Second");
    await key("Enter");
    assert.deepEqual(savedCards().map((card) => [card.title, card.group]), [["First", group], ["Second", group]]);
    await tap(document.querySelector("h1"));
    assert.deepEqual(savedCards().map((card) => [card.title, card.group]), [["First", group], ["Second", group]]);
  });
}
test("group menu opens below when it fits and above near the viewport bottom", async () => {
  const control = document.querySelector('[data-column-id="doing"] [data-add-task-control]');
  const originalRect = control.getBoundingClientRect;
  const scrollHeightDescriptor = Object.getOwnPropertyDescriptor(window.Element.prototype, "scrollHeight");
  let bounds = { top: 80, bottom: 130 };
  control.getBoundingClientRect = () => bounds;
  Object.defineProperty(window.Element.prototype, "scrollHeight", {
    configurable: true,
    get() { return this.id?.startsWith("add-task-groups-") ? 180 : scrollHeightDescriptor?.get?.call(this) ?? 0; },
  });
  try {
    await tap(button("Add task group options", control));
    const menu = control.querySelector('[id^="add-task-groups-"]');
    assert.equal(menu.classList.contains("top-full"), true);
    bounds = { top: window.innerHeight - 90, bottom: window.innerHeight - 40 };
    await act(async () => window.dispatchEvent(new Event("resize")));
    assert.equal(menu.classList.contains("bottom-full"), true);
  } finally {
    control.getBoundingClientRect = originalRect;
    if (scrollHeightDescriptor) Object.defineProperty(window.Element.prototype, "scrollHeight", scrollHeightDescriptor);
    else delete window.Element.prototype.scrollHeight;
  }
});
test("Return follows a title group shortcut, including clearing the group", async () => {
  const scope = document.querySelector('[data-column-id="doing"]');
  await tap(button("Add task group options", scope));
  await tap(button("Add Red task", scope));
  await type("First g2");
  await key("Enter");
  assert.deepEqual(savedCards().map((card) => card.group), ["g2"]);
  await type("Second g0");
  await key("Enter");
  assert.deepEqual(savedCards().map((card) => card.group), ["g2", null]);
  await tap(document.querySelector("h1"));
  await add("Plain task");
  await tap(button("Save"));
  assert.equal(savedCards().at(-1).group, null);
});
test("Shift-click selects the full range from the last ordinary task click across columns", async () => {
  for (const [title, column] of [["First", "todo"], ["Middle", "doing"], ["Last", "done"]]) {
    await add(title, column);
    await tap(button("Save"));
  }
  const taskCard = (title) => cards().find((node) => node.textContent.includes(title));
  await act(async () => taskCard("First").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  assert.equal(document.querySelector('[data-task-selection]'), null, "an ordinary click sets the anchor without selecting a task");
  await act(async () => taskCard("Last").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true })));
  assert.match(document.querySelector('[data-task-selection] [role="status"]').textContent, /3 selected/);
  assert.equal(taskCard("First").getAttribute("aria-label").includes(", selected"), true);
  assert.equal(taskCard("Middle").getAttribute("aria-label").includes(", selected"), true);
  assert.equal(taskCard("Last").getAttribute("aria-label").includes(", selected"), true);
});
test("bulk group changes apply across columns, retain selection, clear groups, and undo in one step", async () => {
  for (const [title, column] of [["First g1", "todo"], ["Second g2", "doing"], ["Third g3", "done"], ["Untouched g1", "doing"]]) {
    await add(title, column);
    await tap(button("Save"));
  }
  for (const title of ["First", "Second", "Third"]) {
    const card = cards().find((node) => node.querySelector('[data-card-title]')?.textContent === title);
    await act(async () => card.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })));
  }
  const select = () => document.querySelector('select[aria-label="Group for selected tasks"]');
  const change = async (value) => {
    await tap(select());
    await act(async () => {
      select().value = value;
      select().dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  const groups = () => Object.fromEntries(savedCards().map((card) => [card.title, card.group]));
  assert.equal(select().value, "mixed");
  for (const group of ["g1", "g2", "g3"]) {
    await change(group);
    assert.deepEqual(groups(), { First: group, Second: group, Third: group, Untouched: "g1" });
    assert.equal(select().value, group);
    assert.match(document.querySelector('[data-task-selection] [role="status"]').textContent, /3 selected/);
  }
  await change("");
  assert.deepEqual(groups(), { First: null, Second: null, Third: null, Untouched: "g1" });
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })));
  assert.deepEqual(groups(), { First: "g3", Second: "g3", Third: "g3", Untouched: "g1" });
  const stored = JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
  assert.deepEqual(Object.fromEntries(Object.entries(stored.cardsByCol).map(([column, tasks]) => [column, tasks.map((card) => card.title)])),
    { todo: ["First"], doing: ["Second", "Untouched"], done: ["Third"] });
});

test("bulk due dates support mixed dates, optional times, clearing and undo across columns", async () => {
  for (const [title, column] of [["Alpha g1 due 12/1/2099", "todo"], ["Beta g2 due 12/2/2099", "doing"], ["Untouched due 12/3/2099", "done"]]) {
    await add(title, column);
    await tap(button("Save"));
  }
  const original = savedCards();
  for (const title of ["Alpha", "Beta"]) {
    const card = cards().find((node) => node.querySelector('[data-card-title]')?.textContent === title);
    await act(async () => card.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })));
  }
  const date = () => document.querySelector('input[aria-label="Due date for selected tasks"]');
  const time = () => document.querySelector('input[aria-label="Due time for selected tasks"]');
  const setField = async (field, value) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const values = () => savedCards().filter((card) => card.title !== "Untouched").map((card) => [card.dueDate, card.dueTime, card.dueTimeExplicit]);
  assert.match(document.querySelector('form[aria-label="Due dates for selected tasks"]').textContent, /different due dates/);
  assert.equal(button("Apply due date").disabled, true);
  await setField(date(), "2099-12-10");
  await setField(time(), "09:30");
  await tap(button("Apply due date"));
  assert.deepEqual(values(), [["2099-12-10", "09:30", true], ["2099-12-10", "09:30", true]]);
  assert.match(document.querySelector('[data-task-selection] [role="status"]').textContent, /2 selected/);
  assert.deepEqual(savedCards().map((card) => [card.id, card.group]), original.map((card) => [card.id, card.group]));
  assert.deepEqual(savedCards().find((card) => card.title === "Untouched"), original.find((card) => card.title === "Untouched"));
  await setField(time(), "");
  await tap(button("Apply due date"));
  assert.deepEqual(values(), [["2099-12-10", "23:59", false], ["2099-12-10", "23:59", false]]);
  await tap(button("Clear due dates"));
  assert.deepEqual(values(), [[null, null, false], [null, null, false]]);
  assert.equal(date().value, "");
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })));
  assert.deepEqual(values(), [["2099-12-10", "23:59", false], ["2099-12-10", "23:59", false]]);
  assert.equal(date().value, "2099-12-10");
});

for (const column of ["todo", "doing", "done"]) {
  test(`header + adds an ungrouped task at the top of ${column} and Return continues there`, async () => {
    await add("Earlier", column);
    await tap(button("Save"));
    const scope = document.querySelector(`[data-column-id="${column}"]`);
    assert.equal(await tap(button(`Add task at top of ${scope.querySelector("h2").textContent}`, scope)), true);
    assert.equal(document.activeElement, input());
    assert.equal(scope.querySelector("[data-card-id]"), input().closest("[data-card-id]"));
    assert.equal(savedCards().some((card) => card.isDraft), false, "the empty editor is never persisted");
    await type("Newest");
    await key("Enter");
    assert.equal(scope.querySelector("[data-card-id]"), input().closest("[data-card-id]"));
    await tap(document.querySelector("h1"));
    assert.deepEqual([...scope.querySelectorAll("[data-card-id]")].map((node) => node.textContent.includes("Newest") ? "Newest" : "Earlier"), ["Newest", "Earlier"]);
    assert.equal(savedCards().find((card) => card.title === "Newest").group, null);
    assert.equal(savedCards().some((card) => card.isDraft), false);
  });
}
for (const position of ["top", "bottom"]) {
  test(`${position} empty draft is discarded when the app is interrupted`, async () => {
    if (position === "bottom") await add();
    else {
      const scope = document.querySelector('[data-column-id="doing"]');
      await tap(button(`Add task at top of ${scope.querySelector("h2").textContent}`, scope));
    }
    assert.ok(input());
    assert.equal(savedCards().length, 0);
    await act(async () => window.dispatchEvent(new Event("pagehide")));
    assert.equal(cards().length, 0);
    assert.equal(savedCards().length, 0);
  });
}

test("reopening after an abandoned draft does not restore an empty task", async () => {
  await add();
  assert.equal(savedCards().length, 0);
  await act(async () => root.unmount());
  root = createRoot(document.getElementById("root"));
  await act(async () => root.render(React.createElement(App)));
  assert.equal(cards().length, 0);
});

test("interruption commits a named draft", async () => {
  await add("Finish report");
  await act(async () => window.dispatchEvent(new Event("pagehide")));
  assert.equal(savedCards()[0].title, "Finish report");
  assert.equal(savedCards()[0].isDraft, false);
});
for (const method of ["Return", "blur", "stopwatch"]) {
  test(`whitespace-only draft + ${method} leaves no task`, async () => {
    await add("   ");
    assert.equal(button("Save").disabled, true);
    if (method === "Return") await key("Enter");
    else if (method === "stopwatch") await tap(button("Start stopwatch"));
    else await act(async () => input().blur());
    assert.equal(cards().length, 0);
    assert.equal(savedCards().length, 0);
  });
}
for (const column of ["todo", "doing"]) {
  test(`stopwatch tap saves draft in ${column} and starts it without losing the title`, async () => {
    await add("Read Bible", column);
    await tap(button("Start stopwatch"));
    assert.equal(cards().length, 1);
    assert.equal(document.querySelector('[data-column-id="doing"] [data-card-id]'), cards()[0]);
    const [card] = savedCards();
    assert.equal(card.title, "Read Bible");
    assert.equal(card.isDraft, false);
    assert.equal(card.stopwatch.running, true);
  });
}
test("Cancel and Escape discard typed drafts, even when blur follows", async () => {
  for (const method of ["Cancel", "Escape"]) {
    await add("Discard this");
    if (method === "Cancel") await tap(button("Cancel"));
    else await key("Escape");
    assert.equal(savedCards().length, 0);
  }
});
test("clearing an existing title preserves it; later edits still save", async () => {
  await add("Keep me");
  await key("Enter");
  await tap(document.querySelector("h1"));
  assert.equal(await tap(button("Keep me")), true, "title tap focuses the input immediately");
  assert.equal(document.activeElement, input());
  await type(" ");
  await key("Enter");
  assert.equal(savedCards()[0].title, "Keep me");
  await tap(button("Keep me"));
  await type("Renamed");
  await tap(button("Save"));
  assert.equal(savedCards()[0].title, "Renamed");
});
test("IME confirmation does not submit; final Return still does", async () => {
  await add("Composed title");
  await key("Enter", { isComposing: true });
  assert.ok(input());
  await key("Enter");
  assert.equal(savedCards()[0].title, "Composed title");
  assert.ok(input(), "the completed Return opens the next draft");
});
test("task options can be opened directly from a draft", async () => {
  await add("Open options");
  await tap(button("Options for task"));
  assert.ok(document.querySelector('[aria-label="Task options"]'));
  assert.equal(savedCards()[0].title, "Open options");
  assert.equal(savedCards()[0].isDraft, false);
});

test("pinned Edit opens with the just-saved draft title", async () => {
  await add("Edit this task");
  await tap(button("Edit task"));
  const modal = document.querySelector('[role="dialog"]');
  assert.ok(modal);
  assert.ok([...modal.querySelectorAll("input")].some((node) => node.value === "Edit this task"));
  assert.equal(savedCards()[0].title, "Edit this task");
});
test("saving a draft still applies duration and due-date shortcuts", async () => {
  await add("Study 25m due tomorrow");
  await tap(button("Save"));
  const [card] = savedCards();
  assert.equal(card.title, "Study");
  assert.equal(card.durationSec, 1500);
  assert.ok(card.dueDate);
  assert.equal(card.isDraft, false);
});
test("[] saves the task and focuses its subtask editor instead of opening another task", async () => {
  await add("Plan trip [] due tomorrow", "doing");
  const shortcut = document.querySelector('[data-title-shortcut][data-shortcut-label="Open subtask editor"]');
  assert.equal(shortcut?.textContent, "[]");
  await key("Enter");
  const [card] = savedCards().filter((item) => item.title === "Plan trip");
  assert.ok(card?.dueDate);
  assert.equal(card.isDraft, false);
  assert.equal(input(), null, "Enter does not open the next task draft");
  const subtaskInput = document.querySelector(`[data-card-id="${card.id}"] input[aria-label="New subtask"]`);
  assert.ok(subtaskInput);
  assert.equal(document.activeElement, subtaskInput);
});
test("[] also opens the subtask editor when renaming a saved task", async () => {
  await add("Plan trip");
  await tap(button("Save"));
  await tap(button("Plan trip"));
  await type("Plan trip []");
  await key("Enter");
  assert.equal(savedCards()[0].title, "Plan trip");
  assert.equal(document.activeElement?.getAttribute("aria-label"), "New subtask");
});
test("Save with [] opens the subtask editor without creating a blank task", async () => {
  await add("Plan trip []");
  await tap(button("Save"));
  assert.deepEqual(savedCards().map((card) => card.title), ["Plan trip"]);
  assert.equal(document.activeElement?.getAttribute("aria-label"), "New subtask");
});
test("subtask menu stopwatches add into the task total and pause on completion", async () => {
  await add("Project []", "todo");
  await key("Enter");
  const createSubtask = async (title) => {
    await act(async () => {
      const field = document.querySelector('input[aria-label="New subtask"]');
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, title);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => document.querySelector('input[aria-label="New subtask"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  };
  await createSubtask("Research");
  await createSubtask("Write");
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    await tap(button("Options for subtask Research"));
    const firstMenu = document.querySelector('[role="dialog"][aria-label="Options for subtask Research"]');
    assert.deepEqual([...firstMenu.querySelectorAll("button")].map((item) => item.textContent), ["Edit subtask", "Delete subtask"]);
    await tap(button("Start subtask Research stopwatch", document.querySelector('[data-subtask-id]')));
    assert.equal(savedCards()[0].subtasks[0].stopwatch.running, true);
    assert.ok(document.querySelector('[data-column-id="doing"] [data-card-title]'), "starting a subtask clock moves a To Do task to Doing");
    assert.equal([...document.querySelectorAll('[data-card-id] button[aria-label="Pause stopwatch"]')].length, 1, "one task stopwatch controls the linked total");
    now += 5000;
    await tap(button("Pause subtask Research stopwatch", document.querySelector('[data-subtask-id]')));
    assert.equal(savedCards()[0].subtasks[0].stopwatch.elapsedSec, 5);
    await tap(button("Start subtask Write stopwatch", [...document.querySelectorAll('[data-subtask-id]')][1]));
    now += 3000;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 120)); });
    assert.equal(button("Edit elapsed time, 0:08").textContent, "0:08");
    await tap(button("Pause stopwatch", document.querySelector('[data-card-id]')));
    assert.equal(savedCards()[0].subtasks[1].stopwatch.running, false);
    assert.equal(savedCards()[0].subtasks[0].stopwatch.elapsedSec, 5);
    await tap(button("Resume stopwatch", document.querySelector('[data-card-id]')));
    assert.equal(savedCards()[0].stopwatch.running, true);
    assert.ok(savedCards()[0].subtasks.every((subtask) => !subtask.stopwatch.running));
    now += 2000;
    await tap(button("Pause stopwatch", document.querySelector('[data-card-id]')));
    assert.equal(savedCards()[0].subtasks[0].stopwatch.elapsedSec, 5);
    assert.equal(savedCards()[0].subtasks[1].stopwatch.elapsedSec, 3);
    await tap(button("Edit elapsed time, 0:10"));
    await act(async () => {
      const field = document.querySelector('input[aria-label="Edit elapsed time"]');
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "0:20");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => document.querySelector('input[aria-label="Edit elapsed time"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    assert.equal(savedCards()[0].stopwatch.elapsedSec + savedCards()[0].subtasks.reduce((sum, subtask) => sum + subtask.stopwatch.elapsedSec, 0), 20);
    await tap(button("Edit elapsed time, 0:20"));
    await act(async () => {
      const field = document.querySelector('input[aria-label="Edit elapsed time"]');
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "0:06");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => document.querySelector('input[aria-label="Edit elapsed time"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    assert.equal(savedCards()[0].subtasks.reduce((sum, subtask) => sum + subtask.stopwatch.elapsedSec, 0), 6);
    await tap(button("Reset stopwatch", document.querySelector('[data-card-id]')));
    assert.ok(savedCards()[0].subtasks.every((subtask) => subtask.stopwatch.elapsedSec === 0 && !subtask.stopwatch.running));
    await tap(button("Resume subtask Write stopwatch", [...document.querySelectorAll('[data-subtask-id]')][1]));
    now += 3000;
    await tap(button("Options for Project"));
    await tap(button("Move to"));
    await tap(button("Move to Done"));
    const saved = savedCards().find((card) => card.title === "Project");
    assert.equal(saved.subtasks[1].stopwatch.running, false);
    assert.equal(saved.subtasks[1].stopwatch.elapsedSec, 3);
  } finally {
    Date.now = realNow;
  }
});
test("subtask menu edits and deletes the selected subtask", async () => {
  await add("Project []");
  await key("Enter");
  await act(async () => {
    const field = document.querySelector('input[aria-label="New subtask"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "Draft");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector('input[aria-label="New subtask"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  await tap(button("Start subtask Draft stopwatch", document.querySelector('[data-subtask-id]')));
  const row = document.querySelector('[data-subtask-id]');
  await tap([...row.querySelectorAll('button[aria-label]')].find((item) => item.getAttribute("aria-label").startsWith("subtask Draft elapsed time")));
  await act(async () => {
    const field = document.querySelector('input[aria-label="Edit subtask Draft elapsed time"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "1:30");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector('input[aria-label="Edit subtask Draft elapsed time"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  assert.equal(savedCards()[0].subtasks[0].stopwatch.elapsedSec, 90);
  await tap(button("Reset subtask Draft stopwatch", row));
  assert.equal(savedCards()[0].subtasks[0].stopwatch.elapsedSec, 0);
  await tap(button("Remove subtask Draft stopwatch", row));
  assert.equal(savedCards()[0].subtasks[0].stopwatch, null);
  assert.ok(button("Remove stopwatch", document.querySelector('[data-card-id]')), "the task stopwatch remains after removing the subtask clock");
  await tap(button("Options for subtask Draft"));
  await tap(button("Edit subtask", document.querySelector('[role="dialog"][aria-label="Options for subtask Draft"]')));
  const editField = document.querySelector('input[aria-label="Edit subtask"]');
  assert.equal(document.activeElement, editField);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(editField, "Revised");
    editField.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => editField.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  assert.equal(savedCards()[0].subtasks[0].title, "Revised");
  await tap(button("Options for subtask Revised"));
  await tap(button("Delete subtask", document.querySelector('[role="dialog"][aria-label="Options for subtask Revised"]')));
  assert.deepEqual(savedCards()[0].subtasks, []);
});
test("starting a subtask clock carries existing task stopwatch time into the linked total", async () => {
  await add("Project []");
  await key("Enter");
  await act(async () => {
    const field = document.querySelector('input[aria-label="New subtask"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "Research");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector('input[aria-label="New subtask"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    await tap(button("Start stopwatch", document.querySelector('[data-card-id]')));
    now += 10000;
    await tap(button("Start subtask Research stopwatch", document.querySelector('[data-subtask-id]')));
    const card = savedCards()[0];
    assert.equal(card.stopwatch.elapsedSec, 10);
    assert.equal(card.stopwatch.running, false);
    assert.equal(card.subtasks[0].stopwatch.elapsedSec, 0);
    await tap(button("Pause stopwatch", document.querySelector('[data-card-id]')));
    assert.equal(savedCards()[0].subtasks[0].stopwatch.elapsedSec, 0);
    assert.equal(savedCards()[0].stopwatch.elapsedSec, 10);
  } finally {
    Date.now = realNow;
  }
});
test("settings toggle moves the subtask start button between the row and menu", async () => {
  await add("Project []");
  await key("Enter");
  await act(async () => {
    const field = document.querySelector('input[aria-label="New subtask"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "Research");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector('input[aria-label="New subtask"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  assert.ok(button("Start subtask Research stopwatch", document.querySelector('[data-subtask-id]')));
  await tap(document.querySelector('button[title="Settings"]'));
  const checkbox = [...document.querySelectorAll('[role="dialog"][aria-label="Settings"] label')].find((label) => label.textContent.includes("Show subtask stopwatch button")).querySelector('input[type="checkbox"]');
  assert.equal(checkbox.checked, true);
  await tap(checkbox);
  assert.equal(localStorage.getItem("tasky:subtask-stopwatch-button"), "false");
  await tap(document.querySelector('[role="dialog"][aria-label="Settings"] button'));
  assert.equal(button("Start subtask Research stopwatch", document.querySelector('[data-subtask-id]')), undefined);
  await tap(button("Options for subtask Research"));
  await tap(button("Start stopwatch", document.querySelector('[role="dialog"][aria-label="Options for subtask Research"]')));
  assert.ok(button("Pause subtask Research stopwatch", document.querySelector('[data-subtask-id]')), "active controls stay visible when the shortcut is off");
});
test("title shortcuts highlight the exact text and show the saved values on hover", async () => {
  await add("Study 25m g2 due tomorrow at 11am");
  const shortcuts = [...document.querySelectorAll("[data-title-shortcut]")];
  assert.deepEqual(shortcuts.map((node) => node.textContent), ["25m", "g2", "due tomorrow at 11am"]);
  assert.equal(shortcuts[0].dataset.shortcutLabel, "Timer: 25 min");
  assert.equal(shortcuts[1].dataset.shortcutLabel, "Group: Blue");
  assert.match(shortcuts[2].dataset.shortcutLabel, /^Due .* at 11:00 AM$/);
  shortcuts[0].getBoundingClientRect = () => ({ left: 5, right: 30, top: 5, bottom: 25 });
  await act(async () => input().dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 10, clientY: 10 })));
  assert.equal(document.querySelector('[role="tooltip"]').textContent, "Timer: 25 min");
  await key("Enter");
  assert.equal(savedCards()[0].title, "Study");
  assert.equal(savedCards()[0].durationSec, 1500);
  assert.equal(savedCards()[0].dueTime, "11:00");
  await type("Next task");
  await tap(button("Save"));
  assert.equal(savedCards()[1].group, "g2");
});
test("preview keeps character positions after a due phrase and explains segmented timers", async () => {
  await add("Study due tomorrow 25m/5m g1");
  const shortcuts = [...document.querySelectorAll("[data-title-shortcut]")];
  assert.deepEqual(shortcuts.map((node) => node.textContent), ["due tomorrow", "25m", "5m", "g1"]);
  assert.equal(shortcuts[1].dataset.shortcutLabel, "Timer: 25 min + 5 min (2 segments)");
  await act(async () => { input().scrollLeft = 120; input().dispatchEvent(new Event("scroll", { bubbles: true })); });
  assert.equal(shortcuts[0].parentElement.style.transform, "translateX(-120px)");
  await tap(button("Save"));
  assert.equal(savedCards()[0].segments.length, 2);
});
test("invalid date text is not highlighted and deleting shortcuts removes the preview", async () => {
  await add("Report due Sept 31");
  assert.equal(document.querySelector("[data-title-shortcut]"), null);
  await type("Report 25m due clear g0");
  assert.deepEqual([...document.querySelectorAll("[data-title-shortcut]")].map((node) => node.dataset.shortcutLabel), ["Timer: 25 min", "Remove due date", "Group: No group"]);
  await type("Report");
  assert.equal(document.querySelector("[data-title-shortcut]"), null);
  assert.equal(document.querySelector('[role="status"]'), null);
});
test("natural weekday and time in a new task become a due date", async () => {
  await add("Meeting with Client Wednesday at 11am");
  await tap(button("Save"));
  const [card] = savedCards();
  assert.equal(card.title, "Meeting with Client");
  assert.equal(card.dueTime, "11:00");
  assert.equal(card.dueTimeExplicit, true);
  assert.ok(card.dueDate);
  assert.equal(card.durationSec, 0);
});
test("flagging a task places it at the top of its current column", async () => {
  await add("First");
  await tap(button("Save"));
  await add("Priority");
  await tap(button("Save"));
  const priorityCard = [...document.querySelectorAll('[data-column-id="doing"] [data-card-id]')]
    .find((node) => node.textContent.includes("Priority"));
  await tap(button("Options for Priority", priorityCard));
  await tap(button("Flag as important", priorityCard));
  const titles = [...document.querySelectorAll('[data-column-id="doing"] [data-card-id]')]
    .map((node) => node.querySelector('[data-card-title]')?.textContent);
  assert.deepEqual(titles, ["Priority", "First"]);
});

test("archive logs past work as a completed task and adds sessions to existing unfinished tasks", async () => {
  const realNow = Date.now;
  const now = new Date(2026, 9, 9, 10).getTime();
  Date.now = () => now;
  const setField = async (field, value) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  try {
    await add("Study");
    await tap(button("Save"));
    const studyId = savedCards().find((card) => card.title === "Study").id;
    await tap(button("View archive"));
    await tap(button("Log past work"));
    let form = document.querySelector('form[aria-label="Log past work"]');
    await setField(form.querySelector('input:not([type])'), "Morning run");
    let fields = form.querySelectorAll('input[type="datetime-local"]');
    await setField(fields[0], "2026-10-09T08:00");
    await setField(fields[1], "2026-10-09T07:30");
    await tap(button("Save work", form));
    assert.match(form.querySelector('[role="alert"]').textContent, /End time must be after/);
    await setField(fields[1], "2026-10-09T08:30");
    await tap(button("Save work", form));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "30m");
    let stored = JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
    const run = stored.archivedCards.find((card) => card.title === "Morning run");
    assert.equal(run.stopwatch.elapsedSec, 1800);
    assert.deepEqual(run.workLog.sessions, [{ clock: "main", start: new Date(2026, 9, 9, 8).getTime(), end: new Date(2026, 9, 9, 8, 30).getTime() }]);
    assert.ok(run.completedAt);
    await tap(button("Log past work"));
    form = document.querySelector('form[aria-label="Log past work"]');
    await act(async () => {
      const select = form.querySelector("select");
      select.value = studyId;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(form.querySelector('input:not([type])'), null);
    fields = form.querySelectorAll('input[type="datetime-local"]');
    await setField(fields[0], "2026-10-09T08:15");
    await setField(fields[1], "2026-10-09T08:45");
    await tap(button("Save work", form));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "45m", "manual overlaps count once");
    stored = JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
    const study = Object.values(stored.cardsByCol).flat().find((card) => card.id === studyId);
    assert.equal(study.stopwatch.elapsedSec, 1800);
    assert.equal(Boolean(study.completedAt), false, "logging does not complete existing tasks");
    const runRow = document.querySelector('article[aria-label="Morning run, 30m worked"]');
    await tap([...runRow.querySelectorAll('button')].find((node) => node.getAttribute('aria-label')?.startsWith('Morning run:')));
    form = document.querySelector('form[aria-label="Edit session times"]');
    fields = form.querySelectorAll('input[type="datetime-local"]');
    assert.equal(fields[0].value, "2026-10-09T08:00");
    await setField(fields[1], "2026-10-09T10:15");
    await tap(button("Save times", form));
    assert.match(form.querySelector('[role="alert"]').textContent, /current time/);
    await setField(fields[0], "2026-10-09T08:05");
    await setField(fields[1], "2026-10-09T08:25");
    await tap(button("Save times", form));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "40m", "edited sessions still count overlaps once");
    stored = JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
    const edited = stored.archivedCards.find((card) => card.id === run.id);
    assert.equal(edited.stopwatch.elapsedSec, 1200);
    assert.equal(edited.completedAt, run.completedAt);
    assert.deepEqual(edited.workLog.sessions, [{ clock: "main", start: new Date(2026, 9, 9, 8, 5).getTime(), end: new Date(2026, 9, 9, 8, 25).getTime() }]);
    await tap(button("Completed tasks (1)"));
    assert.ok(document.querySelector('[role="dialog"]').textContent.includes("Morning run"));
    assert.ok(document.querySelector('[role="dialog"]').textContent.includes("20:00 total stopwatch time"));
  } finally { Date.now = realNow; }
});

test("archive drags move or resize one finished session, with preview, cancellation, and future bounds", async () => {
  const realNow = Date.now;
  const now = new Date(2026, 9, 9, 10).getTime();
  const at = (hour, minute = 0) => new Date(2026, 9, 9, hour, minute).getTime();
  Date.now = () => now;
  const archived = { id: "walk", title: "Walk", segments: [], subtasks: [], completedAt: at(9), archivedAt: now,
    stopwatch: { running: false, elapsedSec: 1800, lastStartTs: null },
    workLog: { since: at(8), sessions: [{ clock: "main", start: at(8), end: at(8, 30) }] } };
  const yesterday = (hour, minute = 0) => new Date(2026, 9, 8, hour, minute).getTime();
  const earlier = { ...archived, id: "study", title: "Study", workLog: { since: yesterday(8), sessions: [
    { clock: "main", start: yesterday(8), end: yesterday(10) },
    { clock: "main", start: yesterday(9), end: yesterday(11) },
  ] } };
  const saved = () => JSON.parse(localStorage.getItem("kanban-timer-board:v1")).archivedCards[0];
  const ends = () => saved().workLog.sessions.map(({ start, end }) => [start, end]);
  const bar = () => {
    const node = document.querySelector('section[aria-label="Daily activity"] article button[aria-label^="Walk:"]');
    node.parentElement.getBoundingClientRect = () => ({ width: 720, left: 0 });
    return node;
  };
  const pointer = async (node, type, clientX, pointerType = "mouse") => act(async () => {
    node.dispatchEvent(new window.PointerEvent(type, { clientX, pointerId: 1, pointerType, isPrimary: true, button: 0, bubbles: true }));
  });
  try {
    await act(async () => root.unmount());
    localStorage.setItem("kanban-timer-board:v1", JSON.stringify({ cardsByCol: { todo: [], doing: [], done: [] }, archivedCards: [archived, earlier] }));
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
    await tap(button("View archive"));
    let node = bar();
    const originalLeft = node.style.left;
    await pointer(node, "pointerdown", 247);
    await pointer(node, "pointermove", 262);
    assert.notEqual(node.style.left, originalLeft, "moving previews the new position");
    assert.deepEqual(ends(), [[at(8), at(8, 30)]], "preview has not saved yet");
    await pointer(node, "pointercancel", 262);
    assert.equal(node.style.left, originalLeft);
    await pointer(node, "pointerup", 262);
    assert.deepEqual(ends(), [[at(8), at(8, 30)]]);
    await pointer(node, "pointerdown", 247);
    await pointer(node, "pointermove", 262);
    await pointer(node, "pointerup", 262);
    assert.deepEqual(ends(), [[at(8, 30), at(9)]]);
    assert.equal(saved().stopwatch.elapsedSec, 1800, "moving keeps the stopwatch duration");
    node = bar();
    await pointer(node.querySelector('[data-session-edge="start"]'), "pointerdown", 255, "touch");
    await pointer(node, "pointermove", 250, "touch");
    await pointer(node, "pointerup", 250, "touch");
    assert.deepEqual(ends(), [[at(8, 20), at(9)]]);
    node = bar();
    await pointer(node.querySelector('[data-session-edge="end"]'), "pointerdown", 270);
    await pointer(node, "pointermove", 330);
    await pointer(node, "pointerup", 330);
    assert.deepEqual(ends(), [[at(8, 20), now]], "dragging an end past now clamps it to the current time");
    await act(async () => node.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true })));
    assert.equal(document.querySelector('form[aria-label="Edit session times"]'), null, "a drag does not also open the time editor");
    assert.equal(saved().stopwatch.elapsedSec, 6000);
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "1h 40m");
    await tap(bar());
    assert.ok(document.querySelector('form[aria-label="Edit session times"]'), "a normal tap still opens the editor");
    await tap(button("Previous day with activity"));
    const merged = document.querySelector('article button[aria-label^="Study:"]');
    assert.equal(merged.querySelector('[data-session-edge]'), null, "the combined bar does not directly edit either session");
    await tap(merged);
    await tap(document.querySelectorAll('article button[aria-pressed="false"]')[1]);
    const picked = document.querySelector('article button[aria-label^="Study:"][tabindex="-1"]');
    picked.parentElement.getBoundingClientRect = () => ({ width: 720, left: 0 });
    await pointer(picked, "pointerdown", 300);
    await pointer(picked, "pointermove", 315);
    await pointer(picked, "pointerup", 315);
    const sessions = JSON.parse(localStorage.getItem("kanban-timer-board:v1")).archivedCards[1].workLog.sessions;
    assert.deepEqual(sessions, [earlier.workLog.sessions[0], { clock: "main", start: yesterday(9, 30), end: yesterday(11, 30) }]);
  } finally { Date.now = realNow; }
});

test("daily activity records unfinished overlapping tasks, corrections, deletion, and completion", async () => {
  const realNow = Date.now;
  let now = new Date(2026, 9, 4, 9).getTime();
  Date.now = () => now;
  const closeArchive = async () => act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  try {
    await add("Research");
    await tap(button("Save"));
    await tap(button("Start stopwatch", cards()[0]));
    now += 3600000;
    await add("Writing");
    await tap(button("Save"));
    await tap(button("Start stopwatch", cards()[1]));
    now += 3600000;
    await tap(button("Pause stopwatch", cards()[0]));
    now += 3600000;
    await tap(button("Pause stopwatch", cards()[1]));
    await tap(button("View archive"));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "3h 0m");
    assert.equal(document.querySelector('section[aria-label="Daily activity"] time')?.dateTime, new Date(now).toISOString());
    assert.equal(document.querySelectorAll('section[aria-label="Daily activity"] .z-10').length, 3, "now marker aligns across total and task time bars");
    assert.equal(document.querySelectorAll('section[aria-label="Daily activity"] article').length, 2);
    const session = [...document.querySelectorAll('section[aria-label="Daily activity"] button')].find((node) => node.getAttribute("aria-label")?.startsWith("Research:"));
    await tap(session);
    assert.match(document.querySelector('section[aria-label="Daily activity"] [role="status"]').textContent, /Research:.*2h 0m/);
    await closeArchive();
    await tap(button("Edit elapsed time, 2:00:00", cards()[1]));
    await act(async () => {
      const field = document.querySelector('input[aria-label="Edit elapsed time"]');
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "1:30:00");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => document.querySelector('input[aria-label="Edit elapsed time"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    await tap(button("View archive"));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "2h 30m", "the corrected Writing session partly overlaps Research");
    await closeArchive();
    await tap(button("Options for Writing"));
    await tap(button("Delete task"));
    await tap(button("Options for Research"));
    await tap(button("Move to"));
    await tap(button("Move to Done"));
    await tap(button("Archive completed tasks"));
    await tap(button("View archive"));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "2h 0m");
    assert.deepEqual([...document.querySelectorAll('section[aria-label="Daily activity"] article h5')].map((node) => node.textContent), ["Research"]);
    await tap(button("Completed tasks (1)"));
    assert.match(document.querySelector('[role="dialog"]').textContent, /Research/);
    assert.doesNotMatch(document.querySelector('[role="dialog"]').textContent, /Writing/);
    const stored = JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
    assert.equal(stored.archivedCards.length, 2);
    assert.equal(stored.archivedCards.filter((card) => !card.activityOnly).length, 1);
    await act(async () => root.unmount());
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
    await tap(button("View archive"));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "2h 0m", "deleted time stays excluded after reload");
    assert.deepEqual([...document.querySelectorAll('section[aria-label="Daily activity"] article h5')].map((node) => node.textContent), ["Research"]);
  } finally { Date.now = realNow; }
});


test("manually setting a Done task stopwatch logs past work and preserves completed totals", async () => {
  const realNow = Date.now;
  const now = new Date(2026, 9, 4, 11, 30).getTime();
  Date.now = () => now;
  try {
    await add("Read Bible", "done");
    await tap(button("Save"));
    await tap(button("Start stopwatch", cards()[0]));
    await tap(button("Pause stopwatch", cards()[0]));
    await tap(button("Edit elapsed time, 0:00", cards()[0]));
    await act(async () => {
      const field = document.querySelector('input[aria-label="Edit elapsed time"]');
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(field, "10:00");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => document.querySelector('input[aria-label="Edit elapsed time"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    assert.deepEqual(savedCards()[0].workLog.sessions, [{ clock: "main", start: now - 600000, end: now }]);
    await tap(button("Archive completed tasks"));
    await tap(button("View archive"));
    assert.equal(document.querySelector('[data-testid="daily-work-total"]').textContent, "10m");
    assert.match(document.querySelector('section[aria-label="Daily activity"]').textContent, /Read Bible/);
    await tap(button("Completed tasks (1)"));
    assert.match(document.querySelector('[role="dialog"]').textContent, /10:00 total task time/);
  } finally { Date.now = realNow; }
});

test("Doing drop toggle persists and starts a new stopwatch with activity history", async () => {
  const realNow = Date.now;
  const now = new Date(2026, 9, 5, 9).getTime();
  Date.now = () => now;
  const drop = async (id, fromCol, toCol) => {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { types: ["application/x-card"], getData: () => JSON.stringify({ cardId: id, fromCol }) } });
    await act(async () => document.querySelector(`[data-column-id="${toCol}"]`).dispatchEvent(event));
  };
  try {
    await add("Reading", "todo");
    await tap(button("Save"));
    const id = savedCards()[0].id;
    await drop(id, "todo", "doing");
    assert.ok(!savedCards()[0].stopwatch, "off by default");
    await drop(id, "doing", "todo");
    await tap(document.querySelector('button[title="Settings"]'));
    const checkbox = [...document.querySelectorAll('[aria-label="Settings"] label')]
      .find((label) => label.textContent.includes("Start unstarted stopwatches")).querySelector("input");
    await tap(checkbox);
    assert.equal(localStorage.getItem("tasky:auto-start-stopwatch-on-drop"), "true");
    await tap(button("Close"));
    await act(async () => root.unmount());
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
    await drop(id, "todo", "doing");
    assert.equal(savedCards()[0].stopwatch.running, true);
    assert.equal(savedCards()[0].stopwatch.lastStartTs, now);
    assert.deepEqual(savedCards()[0].workLog.sessions, [{ clock: "main", start: now, end: null }]);
    await drop(id, "doing", "doing");
    assert.equal(savedCards()[0].workLog.sessions.length, 1);
  } finally { Date.now = realNow; }
});

test("automatic archiving defaults on and fires at local midnight without a running timer", async () => {
  const realNow = Date.now;
  const realTimeout = window.setTimeout;
  let now = new Date(2026, 9, 15, 23, 59, 30).getTime();
  let atMidnight;
  Date.now = () => now;
  window.setTimeout = (callback, delay, ...args) => {
    if (delay === 30_000) { atMidnight = callback; return -1; }
    return realTimeout.call(window, callback, delay, ...args);
  };
  try {
    await add("Finished today", "done");
    await tap(button("Save"));
    const completed = savedCards()[0];
    assert.equal(localStorage.getItem("tasky:auto-archive-done"), "true");
    assert.equal(typeof atMidnight, "function");
    now += 30_000;
    await act(async () => atMidnight());
    assert.equal(savedCards().length, 0);
    const stored = JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
    assert.equal(stored.archivedCards[0].id, completed.id);
    assert.equal(stored.archivedCards[0].completedAt, completed.completedAt);
    await tap(button("View archive"));
    await tap(button("Completed tasks (1)"));
    await tap(button(`Restore ${completed.title} to Done`));
    assert.equal(savedCards().length, 1, "restored tasks are not immediately re-archived");
    now += 24 * 3600_000;
    await act(async () => window.dispatchEvent(new Event("focus")));
    assert.equal(savedCards().length, 0, "returning to a sleeping app catches up at the next day");
    assert.equal(JSON.parse(localStorage.getItem("kanban-timer-board:v1")).archivedCards.length, 1);
  } finally { Date.now = realNow; window.setTimeout = realTimeout; }
});

test("auto-archive can be disabled persistently, catches up on enabling and on reopen", async () => {
  const realNow = Date.now;
  let now = new Date(2026, 9, 15, 18).getTime();
  Date.now = () => now;
  const remount = async () => {
    await act(async () => root.unmount());
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
  };
  const openToggle = async () => {
    await tap(document.querySelector('button[title="Settings"]'));
    return [...document.querySelectorAll('[aria-label="Settings"] label')]
      .find((label) => label.textContent.includes("Automatically archive Done")).querySelector("input");
  };
  try {
    await add("Yesterday's task", "done");
    await tap(button("Save"));
    const toggle = await openToggle();
    assert.equal(toggle.checked, true);
    await tap(toggle);
    await tap(button("Close"));
    now += 24 * 3600_000;
    await act(async () => window.dispatchEvent(new Event("focus")));
    assert.equal(savedCards().length, 1, "disabled checks leave Done alone");
    await remount();
    assert.equal(savedCards().length, 1, "disabled preference survives reload");
    const disabled = await openToggle();
    assert.equal(disabled.checked, false);
    await tap(disabled);
    assert.equal(savedCards().length, 0, "enabling catches up on previous days");
    await tap(button("Close"));
    await add("Finished while offline", "done");
    await tap(button("Save"));
    await act(async () => root.unmount());
    now += 2 * 24 * 3600_000;
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
    assert.equal(savedCards().length, 0);
    const stored = JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
    assert.equal(stored.archivedCards.length, 2, "startup catches up once without duplicates");
  } finally { Date.now = realNow; }
});

test("a daily repeat can be set from the task menu, archives at midnight and stays until completed again", async () => {
  const realNow = Date.now;
  let now = new Date(2026, 11, 1, 9).getTime();
  Date.now = () => now;
  const changeSelect = async (value) => act(async () => {
    const select = document.querySelector('select[aria-label="Repeat"]');
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const board = () => JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
  const refresh = async () => {
    await act(async () => root.unmount());
    root = createRoot(document.getElementById("root"));
    await act(async () => root.render(React.createElement(App)));
  };
  const rollover = async (day) => {
    now = new Date(2026, 11, day, 9).getTime();
    await act(async () => window.dispatchEvent(new Event("focus")));
  };
  try {
    await add("Read Bible", "todo");
    await tap(button("Save"));
    await tap(button("Options for Read Bible"));
    await tap(button("Repeat task"));
    await changeSelect("daily");
    await tap(button("Save"));
    assert.equal(board().cardsByCol.todo[0].recurrence.frequency, "daily");
    assert.match(button("Edit repeat schedule").textContent, /Daily/);
    await rollover(2);
    assert.equal(board().cardsByCol.todo.length, 1);
    await tap(button("Options for Read Bible"));
    await tap(button("Move to"));
    await tap(button("Move to Done"));
    assert.equal(board().cardsByCol.todo.length, 0);
    await rollover(3);
    assert.equal(board().cardsByCol.done.length, 0);
    assert.equal(board().archivedCards.length, 1);
    assert.equal(board().cardsByCol.todo.length, 1);
    assert.equal(board().cardsByCol.todo[0].title, "Read Bible");
    assert.notEqual(board().cardsByCol.todo[0].id, board().archivedCards[0].id);
    await rollover(5);
    await refresh();
    assert.equal(board().cardsByCol.todo.length, 1);
    await tap(button("Options for Read Bible"));
    await tap(button("Move to"));
    await tap(button("Move to Done"));
    await tap(button("Archive completed tasks"));
    assert.equal(board().cardsByCol.todo.length, 0);
    await tap(button("View archive"));
    await tap(button("Repeats (1)"));
    assert.match(document.querySelector('section[aria-label="Recurring tasks"]').textContent, /Read Bible.*Next:/);
    await tap(button("Edit repeat for Read Bible"));
    await changeSelect("");
    await tap(button("Save"));
    assert.match(document.querySelector('section[aria-label="Recurring tasks"]').textContent, /No recurring tasks/);
    await rollover(6);
    assert.equal(board().cardsByCol.todo.length, 0);
    assert.equal(board().archivedCards.length, 2);
  } finally { Date.now = realNow; }
});

test("Done archives with one tap and offers an Undo that restores the whole batch without reverting other edits", async () => {
  const realNow = Date.now;
  let now = new Date(2026, 11, 10, 9).getTime();
  Date.now = () => now;
  const board = () => JSON.parse(localStorage.getItem("kanban-timer-board:v1"));
  const doneColumn = () => document.querySelector('[data-column-id="done"]');
  const archive = () => button("Archive completed tasks", doneColumn());
  try {
    assert.equal(archive().disabled, true);
    assert.equal(doneColumn().querySelector('summary[aria-label="Archive options"]'), null);
    for (const title of ["Finished first", "Finished second"]) {
      await add(title, "done");
      await tap(button("Save"));
    }
    await add("Still working", "doing");
    await tap(button("Save"));
    const running = cards().find((card) => card.querySelector('[data-card-title]')?.textContent === "Still working");
    await tap(button("Start stopwatch", running));
    const initial = board().cardsByCol.done.map((card) => card.id);
    assert.equal(archive().disabled, false);
    await tap(archive());
    assert.deepEqual(board().cardsByCol.done, []);
    assert.deepEqual(board().archivedCards.map((card) => card.id), initial);
    assert.equal(archive().disabled, true);
    assert.match(doneColumn().querySelector('[role="status"]').textContent, /Archived 2 tasks/);
    // Pausing another clock after archiving is not rolled back by Undo.
    now += 120_000;
    await tap(button("Pause stopwatch", running));
    assert.equal(board().cardsByCol.doing[0].stopwatch.elapsedSec, 120);
    await tap(button("Undo archive", doneColumn()));
    assert.deepEqual(board().cardsByCol.done.map((card) => card.id), initial);
    assert.deepEqual(board().archivedCards, []);
    assert.equal(board().cardsByCol.doing[0].stopwatch.elapsedSec, 120);
    assert.equal(board().cardsByCol.doing[0].stopwatch.running, false);
    assert.equal(button("Undo archive", doneColumn()), undefined);
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true })));
    assert.deepEqual(board().archivedCards.map((card) => card.id), initial);
    assert.equal(board().cardsByCol.done.length, 0);
    assert.ok(button("Undo archive", doneColumn()));
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })));
    assert.deepEqual(board().cardsByCol.done.map((card) => card.id), initial);
    assert.deepEqual(board().archivedCards, []);
  } finally { Date.now = realNow; }
});
