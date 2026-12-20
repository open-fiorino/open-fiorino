import { NavigationError } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLostScreen, openNewVersion } from './new-version';

const lost = new TypeError('Failed to fetch dynamically imported module: /chunk-ABC.js');
const failed = (error: unknown) => new NavigationError(1, '/loans?view=plan', error);

describe('a screen of an older version', () => {
  const assign = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal('location', { assign });
    vi.useFakeTimers({ now: new Date('2026-12-22T10:00:00Z') });
  });
  afterEach(() => {
    assign.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('is known by the message of each browser', () => {
    expect(isLostScreen(lost)).toBe(true);
    expect(isLostScreen(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isLostScreen(new Error('Importing a module script failed.'))).toBe(true);
    expect(isLostScreen(new Error('No rights'))).toBe(false);
    expect(isLostScreen('dynamically imported module')).toBe(false);
  });

  it('opens the same address from the server', () => {
    openNewVersion(failed(lost));
    expect(assign).toHaveBeenCalledExactlyOnceWith('/loans?view=plan');
  });

  it('is not opened again and again', () => {
    openNewVersion(failed(lost));
    vi.advanceTimersByTime(9_000);
    expect(() => openNewVersion(failed(lost))).toThrow(lost);
    expect(assign).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(11_000);
    openNewVersion(failed(lost));
    expect(assign).toHaveBeenCalledTimes(2);
  });

  it('leaves every other failure alone', () => {
    const other = new Error('No rights');
    expect(() => openNewVersion(failed(other))).toThrow(other);
    expect(assign).not.toHaveBeenCalled();
  });

  it('opens also where the browser keeps nothing', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
    });
    openNewVersion(failed(lost));
    expect(assign).toHaveBeenCalledTimes(1);
  });
});
