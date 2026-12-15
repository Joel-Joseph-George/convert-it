import type { InstantOutput, InstantTool } from './types';
import { relative } from './jwtDecoder';

export type TimeUnit = 'auto' | 's' | 'ms' | 'us' | 'ns';

export const ZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/New_York',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export interface ParsedTime {
  /** Milliseconds since 1970-01-01 UTC. */
  ms: number;
  /** How the input was read, e.g. "Unix seconds". */
  readAs: string;
}

const UNIT_LABEL: Record<Exclude<TimeUnit, 'auto'>, string> = {
  s: 'Unix seconds',
  ms: 'Unix milliseconds',
  us: 'Unix microseconds',
  ns: 'Unix nanoseconds',
};
const PER_MS: Record<Exclude<TimeUnit, 'auto'>, number> = { s: 1e-3, ms: 1, us: 1e3, ns: 1e6 };

/** Guess the unit of a bare number by its size (seconds are ~10 digits today, ms ~13, µs ~16, ns ~19). */
export function guessUnit(n: number): Exclude<TimeUnit, 'auto'> {
  const abs = Math.abs(n);
  if (abs >= 1e17) return 'ns';
  if (abs >= 1e14) return 'us';
  if (abs >= 1e11) return 'ms';
  return 's';
}

/** A Unix timestamp (any unit) or a date text such as ISO 8601, to milliseconds. */
export function parseTime(text: string, unit: TimeUnit = 'auto'): ParsedTime {
  const trimmed = text.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    const u = unit === 'auto' ? guessUnit(n) : unit;
    const ms = n / PER_MS[u];
    if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) throw new Error('That number is outside the range of dates (about 270,000 years either side of 1970).');
    return { ms, readAs: unit === 'auto' ? `${UNIT_LABEL[u]} (by its size)` : UNIT_LABEL[u] };
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) throw new Error('Not a date or timestamp this tool can read. Try a Unix timestamp (1700000000) or ISO 8601 (2024-05-01T12:30:00Z).');
  // Z, an offset, GMT/UTC, or a zone abbreviation such as EST or CEST at the end.
  const hasZone = /(z|[+-]\d{2}:?\d{2}|gmt|utc|\b[a-z]{2,4}t)\s*$/i.test(trimmed);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  return { ms, readAs: hasZone ? 'Date with a time zone' : dateOnly ? 'Date (midnight UTC)' : 'Date in your local time zone' };
}

/**
 * Browsers (Chrome's ICU data) still report some zones by their old names, e.g. "Asia/Calcutta", and a UTC
 * device may say "Etc/UTC". The current names keep the table familiar and stop UTC from showing twice.
 */
const ZONE_ALIASES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'Etc/UTC': 'UTC',
  'Etc/GMT': 'UTC',
  'Etc/Universal': 'UTC',
  'Etc/Zulu': 'UTC',
  GMT: 'UTC',
  UCT: 'UTC',
};

/** The device's own time zone, under its current name. */
export function localZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return ZONE_ALIASES[zone] ?? zone;
}

export function isValidZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** "2024-05-01 14:30:00 GMT+2" style text in a time zone. */
export function formatInZone(ms: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'shortOffset',
  }).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

export const timestamp: InstantTool = {
  run(input, options) {
    const unit = (['s', 'ms', 'us', 'ns'].includes(String(options.unit)) ? options.unit : 'auto') as TimeUnit;
    const out: InstantOutput[] = [];
    let parsed: ParsedTime;
    if (!input.text.trim()) {
      parsed = { ms: Date.now(), readAs: 'Now (type a timestamp or date to convert it)' };
    } else {
      try {
        parsed = parseTime(input.text, unit);
      } catch (err) {
        return [{ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) }];
      }
    }
    const { ms } = parsed;
    const local = localZone();
    const extra = String(options.zone ?? '').trim();
    out.push({ kind: 'message', tone: 'info', text: `Read as: ${parsed.readAs}.` });
    out.push({
      kind: 'stats',
      items: [
        { label: 'Unix seconds', value: String(Math.floor(ms / 1000)) },
        { label: 'Unix milliseconds', value: String(Math.round(ms)) },
        { label: 'ISO 8601 (UTC)', value: new Date(ms).toISOString() },
        { label: 'Relative', value: relative(ms / 1000) },
        // The device's own locale and time zone.
        { label: 'Your local time', value: new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' }) },
      ],
    });
    if (extra && !isValidZone(extra)) out.push({ kind: 'message', tone: 'error', text: `"${extra}" is not a time zone name. Use an IANA name such as America/Chicago.` });
    const zones = [local, ...ZONES, ...(extra && isValidZone(extra) ? [extra] : [])].filter((z, i, all) => all.indexOf(z) === i);
    out.push({
      kind: 'table',
      label: 'In other time zones',
      columns: ['Time zone', 'Date and time'],
      rows: zones.map((z) => [z === local ? `${z} (yours)` : z, formatInZone(ms, z)]),
      filename: 'timestamp.csv',
    });
    return out;
  },
};
