/**
 * Data Estimate (#488) for a list of links: asks each file's own server how large it is (a HEAD request, nothing is
 * downloaded) and adds the answers up. A link whose server doesn't say is counted as unknown, never guessed.
 */

export type LinkSizeEstimate = { bytes: number; known: number; asked: number };
export type SizeOf = (url: string, signal: AbortSignal) => Promise<number | null>;

const AT_ONCE = 4;
const TIMEOUT_MS = 8_000;
/** More links than this are not asked: the estimate would take longer than it is worth. */
export const MAX_ESTIMATED_LINKS = 60;

/** A whole number of bytes from a Content-Length header; null for a missing, odd or zero one. */
export function contentLength(value: string | null | undefined): number | null {
  if (!value || !/^\d+$/.test(value.trim())) return null;
  const bytes = Number(value.trim());
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
}

/** The size the server gives for a file; null for a web page, a refusal or no answer. */
export async function headSize(url: string, signal: AbortSignal): Promise<number | null> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, TIMEOUT_MS);
  signal.addEventListener('abort', abort);
  try {
    const response = await fetch(url, { method: 'HEAD', signal: controller.signal });
    if (!response.ok || /^text\/html/i.test(response.headers.get('content-type') ?? '')) return null;
    return contentLength(response.headers.get('content-length'));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export async function estimateLinkSizes(urls: readonly string[], signal: AbortSignal, sizeOf: SizeOf = headSize): Promise<LinkSizeEstimate> {
  const queue = urls.slice(0, MAX_ESTIMATED_LINKS);
  const result: LinkSizeEstimate = { bytes: 0, known: 0, asked: queue.length };
  let next = 0;
  const worker = async () => {
    while (next < queue.length && !signal.aborted) {
      const url = queue[next]!;
      next += 1;
      const bytes = await sizeOf(url, signal).catch(() => null);
      if (bytes != null) {
        result.bytes += bytes;
        result.known += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
  return result;
}
