export type DateFieldMode = 'date' | 'datetime' | 'time';
const pad = (value: number) => String(value).padStart(2, '0');

export function dateFieldDay(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dateFieldLocalDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const date = new Date(day + 'T12:00:00');
  return Number.isFinite(date.getTime()) && dateFieldDay(date) === day
    ? date
    : undefined;
}

export function nextDateFieldDay(today: Date) {
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return tomorrow;
}

export function splitDateValue(value: string, mode: DateFieldMode) {
  if (mode === 'time') return { day: '', time: value.slice(0, 5) };
  return { day: value.slice(0, 10), time: value.slice(11, 16) };
}

export function dateFieldClockLabel(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function formatDateValue(value: string, mode: DateFieldMode) {
  const { day, time } = splitDateValue(value, mode);
  const date = dateFieldLocalDay(day);
  const dateText = date?.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  });
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  if (mode === 'time') return validTime ? dateFieldClockLabel(time) : '';
  if (mode === 'date') return dateText ?? '';
  return dateText && validTime ? `${dateText} · ${dateFieldClockLabel(time)}` : '';
}

function parseClock(text: string, requireMarker: boolean) {
  const match = text.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*([ap](?:\.?m\.?)?)?$/i);
  if (!match || (requireMarker && !match[2] && !match[3])) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const marker = match[3]?.[0].toLowerCase();
  if (minute > 59 || hour > 23 || (marker && (hour < 1 || hour > 12))) return null;
  if (marker === 'p' && hour < 12) hour += 12;
  if (marker === 'a' && hour === 12) hour = 0;
  return `${pad(hour)}:${pad(minute)}`;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function parseDay(text: string, today: Date) {
  const cleaned = text.trim().toLowerCase().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/, '');
  if (!cleaned) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return dateFieldLocalDay(cleaned) ? cleaned : null;
  if (cleaned === 'today') return dateFieldDay(today);
  if (cleaned === 'tomorrow') return dateFieldDay(nextDateFieldDay(today));
  const numeric = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(cleaned);
  const monthFirst = /^([a-z]+)\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(cleaned);
  const dayFirst = /^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/.exec(cleaned);
  const monthName = monthFirst?.[1] ?? dayFirst?.[2];
  const month = numeric ? Number(numeric[1]) : MONTHS.findIndex((name) => monthName === name || monthName === name.slice(0, 3)) + 1;
  const day = numeric?.[2] ?? monthFirst?.[2] ?? dayFirst?.[1];
  if (!day || month < 1 || month > 12) return null;
  const year = numeric?.[3] ?? monthFirst?.[3] ?? dayFirst?.[3] ?? String(today.getFullYear());
  const next = `${year}-${pad(month)}-${pad(Number(day))}`;
  return dateFieldLocalDay(next) ? next : null;
}

export function parseDateText(text: string, mode: DateFieldMode, today = new Date()): string | null {
  const value = text.trim();
  if (!value) return '';
  if (mode === 'time') return parseClock(value, false);
  const iso = value.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}:\d{2})(:\d{2})?)?$/);
  if (iso) {
    if (!dateFieldLocalDay(iso[1])) return null;
    if (mode === 'date') return iso[1];
    const time = iso[2] ? parseClock(iso[2], false) : null;
    if (!time || (iso[3] && Number(iso[3].slice(1)) > 59)) return null;
    return `${iso[1]}T${time}${iso[3] ?? ''}`;
  }
  if (mode === 'date') return parseDay(value, today);
  const parts = value.split('·');
  if (parts.length === 2) {
    const day = parseDay(parts[0], today);
    const time = parseClock(parts[1], false);
    return day && time ? `${day}T${time}` : null;
  }
  const timeMatch = value.match(/(?:^|\s|,|at\s)(\d{1,2}(?:[:.]\d{2})?\s*(?:[ap]\.?m?\.?)?)$/i);
  if (!timeMatch) return null;
  const time = parseClock(timeMatch[1], true);
  if (!time) return null;
  const day = parseDay(value.slice(0, value.length - timeMatch[1].length).replace(/(,|\sat)\s*$/i, ''), today);
  return day ? `${day}T${time}` : null;
}

export function dateFieldWithinBounds(value: string, mode: DateFieldMode, min?: string, max?: string) {
  if (!value) return true;
  const comparable = (input: string, end: boolean) => {
    if (mode === 'date') return input.slice(0, 10);
    if (mode === 'time') return input.slice(0, 5);
    if (input.length === 10) return input + (end ? 'T23:59:59' : 'T00:00:00');
    return input.length === 16 ? input + ':00' : input;
  };
  const next = comparable(value, false);
  return (!min || next >= comparable(min, false)) && (!max || next <= comparable(max, true));
}
