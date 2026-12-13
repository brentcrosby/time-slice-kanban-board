import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { secsToHMS } from "../utils/time";

export function GlobalTimerPresets({ presets, running, palette, onSave, onLoad, onDelete }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const border = { borderColor: palette.border };

  return <section aria-label="Timer presets" className="space-y-2 border-t pt-2" style={border}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Presets</h3>
      <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}
        className="header-action-button flex items-center gap-1 rounded-md px-2 py-1.5 text-xs">
        <Plus aria-hidden="true" size={14} />Save preset
      </button>
    </div>
    {adding && <form className="flex items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      if (onSave(name)) { setName(""); setAdding(false); }
    }}>
      <label className="min-w-0 flex-1 text-xs">Preset name (optional)
        <input value={name} maxLength={48} placeholder="e.g. Focus"
          onChange={(event) => setName(event.target.value)}
          className="mt-1 block w-full rounded-md border px-2 py-1.5 text-base md:text-sm"
          style={{ ...border, backgroundColor: palette.surface }} />
      </label>
      <button type="submit" className="header-action-button rounded-md border px-3 py-2 text-sm" style={border}>Save</button>
    </form>}
    {presets.length > 0 ? <ul className="space-y-1">
      {presets.map((preset) => {
        const duration = secsToHMS(preset.durationSec);
        return <li key={preset.id} className="flex items-stretch gap-1">
          <button type="button" disabled={running} onClick={() => onLoad(preset)}
            aria-label={`Load preset ${preset.name}, ${duration}`}
            className="header-action-button flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border px-2 py-2 text-left text-sm disabled:opacity-50"
            style={border}>
            <span className="truncate">{preset.name}</span>
            {preset.name !== duration && <span className="shrink-0 text-xs tabular-nums" style={{ color: palette.subtext }}>{duration}</span>}
          </button>
          <button type="button" aria-label={`Delete preset ${preset.name}, ${duration}`} title="Delete preset"
            onClick={() => onDelete(preset.id)} className="header-action-button rounded-md p-2.5" style={{ color: palette.subtext }}>
            <Trash2 aria-hidden="true" size={15} />
          </button>
        </li>;
      })}
    </ul> : <p className="text-xs" style={{ color: palette.subtext }}>Save a duration you use often.</p>}
    {running && presets.length > 0 && <p className="text-xs" style={{ color: palette.subtext }}>Pause to load a different preset.</p>}
  </section>;
}
