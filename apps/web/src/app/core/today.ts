/** `2026-12-22` in the reader's own time zone, `offset` days later. */
export const today = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE');

/** The day after `iso`. */
export const addDay = (iso: string) => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10);

/** `2026-12`. */
export const thisMonth = () => today().slice(0, 7);
