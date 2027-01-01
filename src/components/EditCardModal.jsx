import React, { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { RepeatSettings } from "./RepeatSettings";
import { normalizeRepeat } from "../utils/recurringTasks";
import { SegmentRowsEditor } from "./SegmentRowsEditor";
import { MIN_SEGMENT_SEC, MAX_SEGMENT_SEC } from "../constants";
import { clamp, uid } from "../utils/misc";
import { parseDurationToSeconds } from "../utils/time";
import { DEFAULT_DUE_TIME, extractDueShortcut } from "../utils/dueDates";
import { parseTaskTitle } from "../utils/taskTitle";
import {
  findNextActiveSegment,
  formatSegmentForInput,
  segmentDraftsFromSegments,
} from "../utils/segments";
import { TITLE_PLACEHOLDERS } from "../constants/titlePlaceholders";
import { useRotatingPlaceholder } from "../hooks/useRotatingPlaceholder";
import { CARD_GROUP_OPTIONS } from "../constants/groups";

const VALID_GROUP_IDS = CARD_GROUP_OPTIONS.filter((option) => option.value).map((option) => option.value);

export function EditCardModal({ card, onClose, onSave, palette }) {
  const [title, setTitle] = useState(card.title);
  const [recurrence, setRecurrence] = useState(() => normalizeRepeat(card.recurrence));
  const [notes, setNotes] = useState(card.notes || "");
  const [dueDate, setDueDate] = useState(card.dueDate || "");
  const [dueTime, setDueTime] = useState(card.dueTimeExplicit ? card.dueTime || "" : "");
  const [dueTouched, setDueTouched] = useState(false);
  const [limitInput, setLimitInput] = useState(card.segments?.length ? formatSegmentForInput(card.durationSec) : "");
  const [timingMode, setTimingMode] = useState(
    (card.segments?.length || 0) > 1 ? "segments" : card.segments?.length ? "single" : "none"
  );
  const [segmentRows, setSegmentRows] = useState(() => card.segments?.length
    ? segmentDraftsFromSegments(card.segments)
    : [{ id: `draft-${uid()}`, value: "" }]
  );
  const [segmentErrors, setSegmentErrors] = useState({});
  const [limitError, setLimitError] = useState("");
  const [groupId, setGroupId] = useState(VALID_GROUP_IDS.includes(card.group) ? card.group : "");
  const [groupTouched, setGroupTouched] = useState(false);
  const showTitlePlaceholder = title.length === 0;
  const {
    placeholder: titlePlaceholder,
    visible: titlePlaceholderVisible,
  } = useRotatingPlaceholder(TITLE_PLACEHOLDERS, showTitlePlaceholder);

  useEffect(() => {
    if (timingMode !== "segments") setSegmentErrors({});
  }, [timingMode]);

  useEffect(() => {
    if (groupTouched) return;
    const match = title.match(/\b(g[0-3])\b/i);
    if (match) {
      const detected = match[1].toLowerCase();
      if (VALID_GROUP_IDS.includes(detected)) setGroupId(detected);
      else setGroupId("");
    }
  }, [title, groupTouched]);

  useEffect(() => {
    if (dueTouched) return;
    const shortcut = extractDueShortcut(title);
    setDueDate(shortcut.dueFound ? shortcut.dueDate || "" : card.dueDate || "");
    setDueTime(shortcut.dueFound ? shortcut.dueTimeExplicit ? shortcut.dueTime : "" : card.dueTimeExplicit ? card.dueTime || "" : "");
  }, [title, dueTouched, card.dueDate, card.dueTime, card.dueTimeExplicit]);

  const handleSegmentChange = (id, value) => {
    setSegmentRows((prev) => prev.map((row) => (row.id === id ? { ...row, value } : row)));
    setSegmentErrors((prev) => ({ ...prev, [id]: undefined }));
  };

  const handleRemoveSegment = (id) => {
    setSegmentRows((prev) => (prev.length <= 1 ? prev : prev.filter((row) => row.id !== id)));
    setSegmentErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleAddSegment = () => {
    setSegmentRows((prev) => [
      ...prev,
      { id: `draft-${uid()}`, value: prev.length ? prev[prev.length - 1].value : formatSegmentForInput(MIN_SEGMENT_SEC) },
    ]);
  };

  const submit = () => {
    if (!title.trim() || (recurrence && !normalizeRepeat(recurrence))) return;
    let durations = [];

    if (timingMode === "segments") {
      const nextErrors = {};
      segmentRows.forEach((row) => {
        const sec = parseDurationToSeconds(row.value);
        if (!sec || sec < MIN_SEGMENT_SEC || sec > MAX_SEGMENT_SEC) {
          nextErrors[row.id] = "Enter 5s–24h";
        } else {
          durations.push(clamp(sec, MIN_SEGMENT_SEC, MAX_SEGMENT_SEC));
        }
      });
      if (Object.keys(nextErrors).length) {
        setSegmentErrors(nextErrors);
        return;
      }
    } else if (timingMode === "single") {
      const sec = parseDurationToSeconds(limitInput);
      if (!sec || sec < MIN_SEGMENT_SEC || sec > MAX_SEGMENT_SEC) {
        setLimitError("Enter 5s–24h");
        return;
      }
      setLimitError("");
      durations = [clamp(sec, MIN_SEGMENT_SEC, MAX_SEGMENT_SEC)];
    }

    const parsedTitle = parseTaskTitle(title);
    if (timingMode === "none" && parsedTitle.segments?.length > 1) {
      durations = parsedTitle.segments.map((sec) => clamp(sec, MIN_SEGMENT_SEC, MAX_SEGMENT_SEC));
    } else if (timingMode === "none" && parsedTitle.durationSec != null) {
      durations = [clamp(parsedTitle.durationSec, MIN_SEGMENT_SEC, MAX_SEGMENT_SEC)];
    }
    const cleanTitle = parsedTitle.cleanTitle?.trim() || title.trim();
    const autoGroup = parsedTitle.groupId;
    const resolvedGroup = groupTouched ? groupId : autoGroup ?? groupId;
    const normalizedCandidate = resolvedGroup ? resolvedGroup.toLowerCase() : "";
    const normalizedGroup = normalizedCandidate && VALID_GROUP_IDS.includes(normalizedCandidate) ? normalizedCandidate : "";

    const segmentsPayload = durations.map((sec, idx) => {
      const existing = card.segments?.[idx];
      const remaining = existing ? clamp(Math.floor(existing.remainingSec ?? sec), 0, sec) : sec;
      return {
        id: existing?.id || `${card.id}-seg-${idx}-${uid()}`,
        durationSec: sec,
        remainingSec: remaining,
      };
    });

    const nextActiveIndex = segmentsPayload.length ? findNextActiveSegment(segmentsPayload) : 0;

    const resolvedDueDate = dueTouched ? dueDate || null : parsedTitle.dueFound ? parsedTitle.dueDate : card.dueDate || null;
    const resolvedDueTime = dueTouched ? dueTime || DEFAULT_DUE_TIME : parsedTitle.dueFound ? parsedTitle.dueTime : card.dueTime || DEFAULT_DUE_TIME;
    const resolvedDueTimeExplicit = dueTouched ? Boolean(dueTime) : parsedTitle.dueFound ? parsedTitle.dueTimeExplicit : Boolean(card.dueTimeExplicit);

    onSave({
      title: cleanTitle,
      notes,
      recurrence: normalizeRepeat(recurrence),
      dueDate: resolvedDueDate,
      dueTime: resolvedDueDate ? resolvedDueTime : null,
      dueTimeExplicit: Boolean(resolvedDueDate && resolvedDueTimeExplicit),
      segments: segmentsPayload,
      group: normalizedGroup || null,
      running: false,
      lastStartTs: null,
      remainingSecAtStart: segmentsPayload[nextActiveIndex]?.remainingSec ?? 0,
      activeSegmentIndex: nextActiveIndex,
      overtime: false,
    });
  };

  return (
    <Modal onClose={onClose} title="Edit Task" palette={palette}>
      <div className="space-y-3">
        <div>
          <label className="block text-sm font-medium md:text-xs" style={{ color: palette.subtext }}>
            Title
          </label>
          <div className="relative mt-1">
            <input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
              className="w-full rounded-xl px-3 py-2 text-base md:text-sm outline-none"
              placeholder=""
              style={{ backgroundColor: "transparent", border: `1px solid ${palette.border}`, color: palette.text }}
            />
            {showTitlePlaceholder ? (
              <span
                className="typing-preview pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 transform text-base md:text-sm transition-opacity duration-300 ease-in-out"
                aria-hidden="true"
                style={{ color: palette.subtext, opacity: titlePlaceholderVisible ? 0.6 : 0 }}
              >
                {titlePlaceholder}
              </span>
            ) : null}
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium md:text-xs" style={{ color: palette.subtext }}>
            Notes
          </label>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                submit();
              }
            }}
            rows={3}
            className="mt-1 w-full rounded-xl px-3 py-2 text-base md:text-sm outline-none"
            style={{ backgroundColor: "transparent", border: `1px solid ${palette.border}`, color: palette.text }}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium md:text-xs" style={{ color: palette.subtext }}>
            Due date
            <input
              type="date"
              value={dueDate}
              onChange={(event) => { setDueTouched(true); setDueDate(event.target.value); }}
              className="mt-1 w-full rounded-xl px-3 py-2 text-base md:text-sm outline-none"
              style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
            />
          </label>
          <label className="block text-sm font-medium md:text-xs" style={{ color: palette.subtext }}>
            Due time (optional)
            <input
              type="time"
              value={dueTime}
              disabled={!dueDate}
              onChange={(event) => { setDueTouched(true); setDueTime(event.target.value); }}
              className="mt-1 w-full rounded-xl px-3 py-2 text-base md:text-sm outline-none disabled:opacity-50"
              style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
            />
          </label>
          <p className="text-xs sm:col-span-2" style={{ color: palette.subtext }}>No time means due by 11:59 PM. Clear the date to remove it.</p>
        </div>
        <RepeatSettings value={recurrence} onChange={setRecurrence} card={card} palette={palette} />
        <div>
          <label className="block text-sm font-medium md:text-xs" style={{ color: palette.subtext }}>
            Timing
          </label>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-sm md:text-xs" style={{ color: palette.subtext }}>
            <label className="inline-flex items-center gap-1">
              <input type="radio" checked={timingMode === "none"} onChange={() => setTimingMode("none")} /> No timer
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="radio" checked={timingMode === "single"} onChange={() => setTimingMode("single")} /> Single limit
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="radio" checked={timingMode === "segments"} onChange={() => setTimingMode("segments")} /> Segments
            </label>
          </div>
          {timingMode === "single" ? (
            <>
              <input
                value={limitInput}
                onChange={(event) => setLimitInput(event.target.value)}
                onFocus={(event) => event.target.select()}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    submit();
                  }
                }}
                className="mt-2 w-full rounded-xl px-3 py-2 text-base md:text-sm outline-none"
                placeholder="25 or 1:00"
                style={{ backgroundColor: "transparent", border: `1px solid ${palette.border}`, color: palette.text }}
              />
              {limitError ? (
                <p className="mt-1 text-[11px]" style={{ color: palette.dangerText }}>
                  {limitError}
                </p>
              ) : null}
            </>
          ) : timingMode === "segments" ? (
            <div className="mt-2 space-y-2">
              <SegmentRowsEditor
                rows={segmentRows}
                errors={segmentErrors}
                onChange={handleSegmentChange}
                onRemove={segmentRows.length > 1 ? handleRemoveSegment : null}
                palette={palette}
                showIndex
                onSubmit={submit}
              />
              <button
                type="button"
                className="interactive-button w-full rounded-md px-2 py-1 text-sm md:text-xs"
                style={{ border: `1px dashed ${palette.border}`, color: palette.subtext }}
                onClick={handleAddSegment}
              >
                Add segment
              </button>
            </div>
          ) : null}
        </div>
        <div>
          <label className="block text-sm font-medium md:text-xs" style={{ color: palette.subtext }}>
            Group
          </label>
          <select
            value={groupTouched ? groupId : groupId || ""}
            onChange={(event) => {
              setGroupTouched(true);
              setGroupId(event.target.value);
            }}
            className="mt-1 w-full rounded-xl px-3 py-2 text-base md:text-sm"
            style={{ backgroundColor: "transparent", border: `1px solid ${palette.border}`, color: palette.text }}
          >
            {CARD_GROUP_OPTIONS.map((option) => (
              <option key={option.value || "none"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="interactive-button rounded-xl px-3 py-2 text-sm"
            style={{ border: `1px solid ${palette.border}` }}
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!title.trim() || Boolean(recurrence && !normalizeRepeat(recurrence))}
            className="interactive-button rounded-xl px-3 py-2 text-sm font-medium disabled:opacity-50"
            style={{ backgroundColor: palette.text, color: palette.bg }}
          >
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}
