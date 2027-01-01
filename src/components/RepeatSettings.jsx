import React from "react";
import { Repeat } from "lucide-react";
import { REPEAT_OPTIONS, normalizeRepeat, nextRepeatAt, formatRepeatDate } from "../utils/recurringTasks";

export function RepeatSettings({ value, onChange, card, palette }) {
  const selected = REPEAT_OPTIONS.find(({ value: id }) => id === value?.frequency);
  const nextAt = selected && (card.completedAt || card.archivedAt) ? nextRepeatAt(card, value) : null;
  const fieldClass = "mt-1 w-full rounded-xl px-3 py-2 text-base md:text-sm outline-none";
  const style = { backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text };
  return <div className="space-y-1.5">
    <label className="block text-sm font-medium md:text-xs" style={{ color: palette.subtext }}>
      <span className="flex items-center gap-1.5"><Repeat size={14} /> Repeat</span>
      <select aria-label="Repeat" value={value?.frequency || ""} onChange={(event) => onChange(event.target.value ? { frequency: event.target.value, interval: 1 } : null)}
        className={fieldClass} style={style}>
        <option value="">Does not repeat</option>
        {REPEAT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
    {selected?.unit && <label className="flex items-center gap-2 text-sm md:text-xs" style={{ color: palette.subtext }}>
      Every
      <input aria-label="Repeat interval" type="number" min="1" max="365" step="1" value={value.interval ?? 1}
        onChange={(event) => onChange({ ...value, interval: event.target.value })} className="w-20 rounded-lg px-2 py-1.5 text-base md:text-sm" style={style} />
      {selected.unit}
    </label>}
    {selected && <p className="text-xs" style={{ color: palette.subtext }}>
      {nextAt != null ? `Next occurrence: ${formatRepeatDate(nextAt)}. ` : ""}
      Repeats after completion. Unfinished tasks stay on the board without creating duplicates.
    </p>}
    {selected && !normalizeRepeat(value) && <p role="alert" className="text-xs" style={{ color: palette.dangerText }}>Enter a whole number from 1 to 365.</p>}
  </div>;
}
