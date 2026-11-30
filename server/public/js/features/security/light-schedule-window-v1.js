/**
 * 画面の昼夜に使う開始と終了。
 * 天文タイマー中は計算済みの時間帯。
 * 手動の保存時刻は入力欄へ残す。
 */

function normalizeHm(value, fallback) {
  const matched = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!matched) return fallback;
  const hour = Number(matched[1]);
  const minute = Number(matched[2]);
  if (hour > 23 || minute > 59) return fallback;
  return `${String(hour).padStart(2, "0")}:${matched[2]}`;
}

export function displayedLightWindowV1(source) {
  const dash = source || {};
  const astro = dash.lightingScheduleMode === "astronomical";
  /* 天文は計算窓を先に使う。
   * 保存した 18:00 では判定しない。 */
  const start = astro
    ? dash.astroScheduleStart ||
      dash.effectiveScheduleStart ||
      dash.deliveredScheduleStart ||
      dash.scheduleStart
    : dash.scheduleStart;
  const end = astro
    ? dash.astroScheduleEnd ||
      dash.effectiveScheduleEnd ||
      dash.deliveredScheduleEnd ||
      dash.scheduleEnd
    : dash.scheduleEnd;
  return {
    start: normalizeHm(start, "18:00"),
    end: normalizeHm(end, "06:00"),
    source: astro ? "astronomical" : "manual",
  };
}
