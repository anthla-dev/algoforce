import { COMPILE_URL, EXPLORER_HOST, readAnswer, type Answer } from '../core/explorer';

export const CANCELLED = 'cancelled';

interface ExplorerJob {
  result: Promise<Answer | { error: string }>;
  cancel: () => void;
}

const EXPLORER_NAME = `Compiler Explorer (${EXPLORER_HOST})`;

function httpError(status: number, retryAfter: string | null): string {
  if (status === 429) return `${EXPLORER_NAME} is busy; try again ${retryAfter && /^\d+$/.test(retryAfter) ? `in ${retryAfter} s` : 'in a moment'}`;
  if (status === 413) return `the code and input are too big for ${EXPLORER_NAME} to take`;
  if (status >= 500) return `${EXPLORER_NAME} had a problem (HTTP ${status}); try again in a moment`;
  return `${EXPLORER_NAME} turned the request down (HTTP ${status})`;
}

export function send(body: object, name: string): ExplorerJob {
  const controller = new AbortController();
  const failed = (error: string) => ({ error: controller.signal.aborted ? CANCELLED : error });
  const result = (async () => {
    let res: Response;
    try {
      res = await fetch(COMPILE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
    } catch {
      return failed(`couldn't reach ${EXPLORER_NAME}; check your connection. Run works without it.`);
    }
    if (!res.ok) return failed(httpError(res.status, res.headers.get('Retry-After')));
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return failed(`${EXPLORER_NAME}'s answer was cut off or wasn't JSON; try again`);
    }
    return readAnswer(json, name) ?? failed(`${EXPLORER_NAME} sent an answer Skeletal couldn't read`);
  })();
  return { result, cancel: () => controller.abort() };
}
