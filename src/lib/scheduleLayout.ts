import { addDays, format } from 'date-fns';

export const DAY_WIDTH = 404;
export const DAY_LANE_WIDTH = 332;
export const DAY_LANE_Y = 80;
export const TASK_X_OFFSET = 12;
export const TIMELINE_START_Y = 144;
export const DAY_START_HOUR = 0;
export const DAY_END_HOUR = 24;
export const HOUR_HEIGHT = 54;
export const SLOT_MINUTES = 15;
export const TASK_CARD_MIN_HEIGHT = 104;
export const DAY_TOTAL_HOURS = DAY_END_HOUR - DAY_START_HOUR;
export const DAY_LANE_HEIGHT = TIMELINE_START_Y + DAY_TOTAL_HOURS * HOUR_HEIGHT + 72;

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function dayColumn(dayIndex: number) {
  return {
    x: dayIndex * DAY_WIDTH,
    y: DAY_LANE_Y,
  };
}

export function weekFitViewport(zoom = 0.72) {
  return {
    x: 84,
    y: -34,
    zoom,
  };
}

export function taskHeight(plannedMinutes: number) {
  return Math.max(TASK_CARD_MIN_HEIGHT, Math.round((plannedMinutes / 60) * HOUR_HEIGHT) - 6);
}

export function timeToY(startMinutes: number) {
  return TIMELINE_START_Y + ((startMinutes - DAY_START_HOUR * 60) / 60) * HOUR_HEIGHT;
}

export function yToStartMinutes(y: number) {
  const rawMinutes = DAY_START_HOUR * 60 + ((y - TIMELINE_START_Y) / HOUR_HEIGHT) * 60;
  const snapped = Math.round(rawMinutes / SLOT_MINUTES) * SLOT_MINUTES;
  return clamp(snapped, DAY_START_HOUR * 60, DAY_END_HOUR * 60 - SLOT_MINUTES);
}

export function positionToSchedule(x: number, y: number) {
  const dayIndex = clamp(Math.round(x / DAY_WIDTH), 0, 6);
  const startMinutes = yToStartMinutes(y);
  return {
    dayIndex,
    startMinutes,
    x: dayColumn(dayIndex).x + TASK_X_OFFSET,
    y: timeToY(startMinutes),
  };
}

export function scheduleToPosition(dayIndex: number, startMinutes: number) {
  return {
    x: dayColumn(dayIndex).x + TASK_X_OFFSET,
    y: timeToY(startMinutes),
  };
}

export function scheduleToIso(weekStart: string, dayIndex: number, minutes: number) {
  const date = addDays(new Date(`${weekStart}T00:00:00`), dayIndex);
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  date.setHours(hour, minute, 0, 0);
  return format(date, "yyyy-MM-dd'T'HH:mm:ss");
}

export function isoToDayIndex(weekStart: string, iso?: string | null) {
  if (!iso) return null;
  const start = new Date(`${weekStart}T00:00:00`).getTime();
  const value = new Date(iso).getTime();
  if (!Number.isFinite(value)) return null;
  return clamp(Math.floor((value - start) / 86400000), 0, 6);
}

export function isoToStartMinutes(iso?: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  const minutes = date.getHours() * 60 + date.getMinutes();
  if (!Number.isFinite(minutes)) return null;
  return clamp(minutes, DAY_START_HOUR * 60, DAY_END_HOUR * 60 - SLOT_MINUTES);
}

export function formatTime(minutes: number) {
  const hour = Math.floor(minutes / 60).toString().padStart(2, '0');
  const minute = (minutes % 60).toString().padStart(2, '0');
  return `${hour}:${minute}`;
}

export function formatTimeRange(startMinutes?: number | null, plannedMinutes = 0) {
  if (startMinutes == null) return 'Saat yok';
  return `${formatTime(startMinutes)} - ${formatTime(startMinutes + plannedMinutes)}`;
}
