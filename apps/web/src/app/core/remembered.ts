const KEY = 'openfiorino.menu';

interface Entry {
  user: number;
  values: Record<string, unknown>;
}

function read(): Entry | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Entry | null;
  } catch {
    return null;
  }
}

/**
 * What the menu was last drawn from, kept in this browser so it does not grow after a refresh. It holds one person at
 * a time and is gone after signing out.
 */
export const remembered = {
  get: <T>(user: number, name: string): T | null => {
    const entry = read();
    return entry?.user === user ? ((entry.values[name] as T | undefined) ?? null) : null;
  },
  set: (user: number, name: string, value: unknown) => {
    const entry = read();
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({ user, values: { ...(entry?.user === user ? entry.values : {}), [name]: value } }),
      );
    } catch {
      // Without storage the menu waits for the server, as on the first visit.
    }
  },
  forget: () => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing was kept.
    }
  },
};
