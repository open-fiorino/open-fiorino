/** `2026-12-22` in the reader's own time zone, `offset` days later. */
export const today = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE');
