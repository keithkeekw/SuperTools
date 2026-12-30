import type { WorldClockInput } from '@supertools/shared';

export const MAX_WORLD_CLOCKS = 5;

export const DEFAULT_WORLD_CLOCKS: WorldClockInput[] = [
  { label: 'PST', timeZone: 'America/Los_Angeles' },
  { label: 'EST', timeZone: 'America/New_York' },
  { label: 'GMT', timeZone: 'Europe/London' },
  { label: 'GMT+8', timeZone: 'Asia/Singapore' },
];

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function zoneOffsetMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const values: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
  }
  const asUtc = Date.UTC(
    values.year ?? 0,
    (values.month ?? 1) - 1,
    values.day ?? 1,
    values.hour ?? 0,
    values.minute ?? 0,
    values.second ?? 0,
  );
  return Math.round((asUtc - date.getTime()) / 60_000);
}

export function isDaylightSaving(date: Date, timeZone: string): boolean {
  const year = date.getUTCFullYear();
  const january = zoneOffsetMinutes(new Date(Date.UTC(year, 0, 15)), timeZone);
  const july = zoneOffsetMinutes(new Date(Date.UTC(year, 6, 15)), timeZone);
  if (january === july) {
    return false;
  }
  const current = zoneOffsetMinutes(date, timeZone);
  return current > Math.min(january, july);
}

export function hasDaylightSavingRule(timeZone: string): boolean {
  const year = new Date().getUTCFullYear();
  const january = zoneOffsetMinutes(
    new Date(Date.UTC(year, 0, 15)),
    timeZone,
  );
  const july = zoneOffsetMinutes(new Date(Date.UTC(year, 6, 15)), timeZone);
  return january !== july;
}

export function timeZoneAbbreviation(date: Date, timeZone: string): string {
  return (
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
      .formatToParts(date)
      .find((part) => part.type === 'timeZoneName')?.value ?? timeZone
  );
}

export function getTimeZoneOptions(extra: string[] = []): string[] {
  const supportedValuesOf = (
    Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    }
  ).supportedValuesOf;
  const values = new Set<string>(['UTC']);
  if (typeof supportedValuesOf === 'function') {
    try {
      for (const value of supportedValuesOf('timeZone')) {
        values.add(value);
      }
    } catch {
      // Fall back to the zones included below.
    }
  }
  for (const clock of DEFAULT_WORLD_CLOCKS) {
    values.add(clock.timeZone);
  }
  for (const value of extra) {
    if (isValidTimeZone(value)) {
      values.add(value);
    }
  }
  return Array.from(values).sort((left, right) => left.localeCompare(right));
}

export function suggestClockLabel(
  timeZone: string,
  existingLabels: string[],
): string {
  const base = timeZoneAbbreviation(new Date(), timeZone).trim() || 'Clock';
  const taken = new Set(
    existingLabels.map((label) => label.trim().toLowerCase()),
  );
  if (!taken.has(base.toLowerCase())) {
    return base;
  }
  let suffix = 2;
  while (taken.has(`${base} ${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${base} ${suffix}`;
}
