import React, { useState } from "react";
import { Repeat } from "lucide-react";
import { RepeatSettings } from "./RepeatSettings";
import { formatRepeatDate, nextRepeatAt, normalizeRepeat, repeatLabel } from "../utils/recurringTasks";

function RecurringTask({ card, palette, onChange }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(() => normalizeRepeat(card.recurrence));
  const next = nextRepeatAt(card);
  return <article className="rounded-xl border p-3" style={{ borderColor: palette.border, color: palette.text }}>
    <div className="flex items-start gap-2">
      <Repeat size={16} className="mt-0.5 shrink-0" style={{ color: palette.subtext }} />
      <div className="min-w-0 flex-1">
        <h4 className="break-words text-sm font-semibold">{card.title}</h4>
        <p className="mt-1 text-xs" style={{ color: palette.subtext }}>
          {repeatLabel(card.recurrence)} · {next != null ? `Next: ${formatRepeatDate(next)}` : "Waiting for completion"}
        </p>
      </div>
      {!editing && <button type="button" aria-label={`Edit repeat for ${card.title}`}
        className="interactive-button rounded-lg border px-3 py-1.5 text-sm" style={{ borderColor: palette.border }}
        onClick={() => { setValue(normalizeRepeat(card.recurrence)); setEditing(true); }}>Edit</button>}
    </div>
    {editing && <div className="mt-3 space-y-2">
      <RepeatSettings value={value} onChange={setValue} card={card} palette={palette} />
      <div className="flex justify-end gap-2">
        <button type="button" className="interactive-button rounded-lg border px-3 py-1.5 text-sm" style={{ borderColor: palette.border }} onClick={() => setEditing(false)}>Cancel</button>
        <button type="button" disabled={Boolean(value && !normalizeRepeat(value))}
          className="interactive-button rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          style={{ color: palette.bg, backgroundColor: palette.text }}
          onClick={() => { onChange(card.id, normalizeRepeat(value)); setEditing(false); }}>Save</button>
      </div>
    </div>}
  </article>;
}

export function RecurringTasks({ cards, palette, onChange }) {
  return <section aria-label="Recurring tasks" className="space-y-3">
    <p className="text-xs" style={{ color: palette.subtext }}>Manage ongoing repeats, including tasks waiting for their next occurrence. Set Repeat to “Does not repeat” to stop a schedule.</p>
    {cards.length ? cards.map((card) => <RecurringTask key={card.id} card={card} palette={palette} onChange={onChange} />)
      : <p className="py-6 text-center text-sm" style={{ color: palette.subtext }}>No recurring tasks. Open any task's editor to set up a repeat.</p>}
  </section>;
}
