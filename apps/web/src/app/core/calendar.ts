import { addDays } from '../ui';

/** An all-day event for a calendar file. `uid` stays the same for the same date, so a second file updates it. */
export interface CalendarEvent {
  uid: string;
  title: string;
  /** `2026-12-31`. */
  day: string;
  /** Days before it when the calendar should remind, at nine in the morning. */
  lead: number;
}

const text = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const compact = (iso: string) => iso.replace(/-/g, '');

/** Lines longer than 75 bytes go on in the next one, after a space (RFC 5545, 3.1). */
function fold(line: string): string {
  const out: string[] = [];
  let now = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(now);
      now = '';
      size = 0;
    }
    now += ch;
    size += n;
  }
  return [...out, now].join('\r\n ');
}

/** Contents of an `.ics` file that Apple, Google and Outlook calendars open. */
export function calendarFile(e: CalendarEvent, now = new Date()): string {
  const stamp = `${now.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OpenFiorino//PL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.uid}@openfiorino`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(e.day)}`,
    `DTEND;VALUE=DATE:${compact(addDays(e.day, 1))}`,
    `SUMMARY:${text(e.title)}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${text(e.title)}`,
    // Nine o'clock on that day, counted from the midnight the event starts at.
    `TRIGGER:${e.lead > 0 ? `-PT${e.lead * 24 - 9}H` : 'PT9H'}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}

/** Hands the event over as a file; the device opens it in its calendar. */
export function addToCalendar(e: CalendarEvent): void {
  const url = URL.createObjectURL(new Blob([calendarFile(e)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${e.uid}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
