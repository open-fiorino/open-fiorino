/**
 * Moves the clock of this program `shift` milliseconds from the real one; it goes on from there. Also sent to the browser as text, so
 * it uses nothing from outside.
 */
export function shiftClock(shift) {
  const Real = Date.real ?? Date;
  const now = () => Real.now() + shift;
  function Shifted(...args) {
    if (!new.target) return new Real(now()).toString();
    return Reflect.construct(Real, args.length ? args : [now()], new.target);
  }
  Shifted.prototype = Real.prototype;
  Shifted.now = now;
  Shifted.parse = Real.parse;
  Shifted.UTC = Real.UTC;
  Shifted.real = Real;
  Shifted.shift = shift;
  globalThis.Date = Shifted;
}

const TIME =
  /\b(now|clock_timestamp|statement_timestamp|transaction_timestamp)\(\)|\b(current_timestamp|current_date|localtimestamp)\b/gi;

/** The same query with every time it asks the database for moved by `shift` milliseconds. */
export function shiftSql(sql, shift) {
  const by = `interval '${shift} milliseconds'`;
  return sql.replace(TIME, (_, call, word) => {
    const name = (call ?? word).toLowerCase();
    if (name === 'current_date') return `((now() + ${by})::date)`;
    if (name === 'localtimestamp') return `(localtimestamp + ${by})`;
    if (name === 'clock_timestamp' || name === 'statement_timestamp') return `(clock_timestamp() + ${by})`;
    return `(now() + ${by})`;
  });
}
