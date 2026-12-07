/** PLAN note links: only http(s) URLs may be clickable; every other scheme (javascript:, data:, mailto:, relative) is plain text. */
export function isSafeLink(href: string | undefined): href is string {
  if (!href) return false;
  try {
    const { protocol } = new URL(href);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
