export function buildFaviconUrl(hostname: string): string | null {
  const host = hostname.trim().toLowerCase();

  if (!host) {
    return null;
  }

  return `https://${host}/favicon.ico`;
}
