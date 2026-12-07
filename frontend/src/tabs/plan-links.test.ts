import { describe, expect, it } from 'vitest';
import { isSafeLink } from './plan-links.ts';

describe('isSafeLink', () => {
  it('accepts http and https', () => {
    expect(isSafeLink('https://example.com/plan')).toBe(true);
    expect(isSafeLink('http://example.com')).toBe(true);
    expect(isSafeLink('HTTPS://EXAMPLE.COM')).toBe(true);
  });
  it('rejects other schemes, relative links and empty values', () => {
    for (const href of ['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,hi', 'mailto:a@b.c', 'ftp://example.com', '/api/dashboard', '#top', 'example.com', '', undefined]) {
      expect(isSafeLink(href)).toBe(false);
    }
  });
});
