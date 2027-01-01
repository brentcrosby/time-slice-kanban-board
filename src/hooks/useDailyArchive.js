import { useEffect } from "react";
import { archiveDoneBeforeToday, nextLocalMidnight } from "../utils/dailyArchive";
import { spawnRecurringTasks } from "../utils/recurringTasks";

export function useDailyArchive(enabled, doneCards, archivedCards, updateBoard) {
  useEffect(() => {
    if (!(enabled && doneCards.length) && ![...doneCards, ...archivedCards].some((card) => card.recurrence && !card.activityOnly)) return;
    let timeout;
    const check = () => {
      window.clearTimeout(timeout);
      const now = Date.now();
      updateBoard((previous) => spawnRecurringTasks(enabled ? archiveDoneBeforeToday(previous, now) : previous, now));
      timeout = window.setTimeout(check, Math.max(1, nextLocalMidnight(now) - now));
    };
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, doneCards, archivedCards, updateBoard]);
}
