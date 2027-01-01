import React, { useState } from "react";
import { Modal } from "./Modal";
import { RepeatSettings } from "./RepeatSettings";
import { normalizeRepeat } from "../utils/recurringTasks";

export function RepeatTaskModal({ card, palette, onSave, onClose }) {
  const [value, setValue] = useState(() => normalizeRepeat(card.recurrence));
  return <Modal title="Repeat task" onClose={onClose} palette={palette}>
    <div className="space-y-3">
      <p className="break-words text-sm font-medium" style={{ color: palette.text }}>{card.title}</p>
      <RepeatSettings card={card} value={value} onChange={setValue} palette={palette} />
      <div className="flex justify-end gap-2">
        <button type="button" className="interactive-button rounded-xl border px-3 py-2 text-sm" style={{ borderColor: palette.border }} onClick={onClose}>Cancel</button>
        <button type="button" disabled={Boolean(value && !normalizeRepeat(value))}
          className="interactive-button rounded-xl px-3 py-2 text-sm font-medium disabled:opacity-50"
          style={{ backgroundColor: palette.text, color: palette.bg }} onClick={() => onSave(normalizeRepeat(value))}>Save</button>
      </div>
    </div>
  </Modal>;
}
