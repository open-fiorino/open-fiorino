import { expect, it } from 'vitest';
import { project, projectOf } from './project.js';

it('reads the version and the address of the site, and nothing that is not one', () => {
  expect(project.version).toMatch(/^\d+\.\d+\.\d+$/);
  const homepage = (value?: string) =>
    projectOf(JSON.stringify({ version: '1.2.3', homepage: value })).homepage;
  expect(homepage('https://bilans.example.com')).toBe('https://bilans.example.com');
  for (const none of [
    undefined,
    '',
    'bilans.example.com',
    'http://bilans.example.com',
    'javascript:alert(1)',
  ])
    expect(homepage(none), none).toBeNull();
});
