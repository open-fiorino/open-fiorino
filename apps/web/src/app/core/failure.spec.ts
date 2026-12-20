import { HttpErrorResponse } from '@angular/common/http';
import { failureOf } from './failure';

describe('failureOf', () => {
  const of = (status: number, message?: string) =>
    failureOf(new HttpErrorResponse({ status, error: message ? { message } : null }));

  it('tells no connection, no access, a missing thing and a fault apart', () => {
    expect(of(0)).toMatchObject({ scene: 'offline', again: true });
    expect(of(403)).toMatchObject({ scene: 'noAccess', again: false });
    expect(of(404, 'Nie ma takiego kredytu.')).toMatchObject({
      scene: 'notFound',
      text: 'Nie ma takiego kredytu.',
      again: false,
    });
    expect(of(400, 'Podaj rok.')).toMatchObject({ scene: 'broken', text: 'Podaj rok.' });
  });

  it('never shows what a broken server said', () => {
    expect(of(500, 'relation "x" does not exist').text).not.toContain('relation');
    expect(failureOf(new Error('boom')).text).not.toContain('boom');
  });
});
