import type { Checker, Language, Problem, ProblemSummary, RunEvent, TestCase } from './types';

// The backend refuses state-changing API calls without this header, which stops
// other websites in the same browser from triggering code execution.
const HEADERS = { 'Content-Type': 'application/json', 'X-CFIDE': '1' };

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const data = await res.json();
      message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
    } catch {
      /* keep the status text */
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export type ProblemPatch = Partial<Omit<Problem, 'id'>>;

export interface RunRequest {
  language: string;
  source: string;
  tests: TestCase[];
  time_limit_ms: number;
  memory_limit_mb: number;
  checker: Checker;
  eps: number;
}

export const api = {
  languages: () => request<Language[]>('GET', '/api/languages'),
  problems: () => request<ProblemSummary[]>('GET', '/api/problems'),
  problem: (id: number) => request<Problem>('GET', `/api/problems/${id}`),
  createProblem: (body: ProblemPatch = {}) => request<Problem>('POST', '/api/problems', body),
  saveProblem: (id: number, body: ProblemPatch) => request<Problem>('PUT', `/api/problems/${id}`, body),
  deleteProblem: (id: number) => request<{ ok: boolean }>('DELETE', `/api/problems/${id}`),
  settings: () => request<Record<string, unknown>>('GET', '/api/settings'),
  putSettings: (values: Record<string, unknown>) => request<Record<string, unknown>>('PUT', '/api/settings', values),
  startRun: (body: RunRequest) => request<{ run_id: string }>('POST', '/api/runs', body),
  cancelRun: (id: string) => request<{ ok: boolean }>('POST', `/api/runs/${id}/cancel`),
};

/** Subscribe to one run's events. Returns a function that closes the stream. */
export function streamRun(runId: string, onEvent: (ev: RunEvent) => void): () => void {
  const source = new EventSource(`/api/runs/${runId}/events`);
  source.onmessage = (msg) => {
    const ev = JSON.parse(msg.data) as RunEvent;
    if (ev.type === 'done' || ev.type === 'error') source.close();
    onEvent(ev);
  };
  source.onerror = () => {
    source.close();
    onEvent({ type: 'error', message: 'Lost the connection to the judge. Is the backend running?' });
  };
  return () => source.close();
}

/** Server-wide events, e.g. a problem arriving from Competitive Companion. */
export function streamServerEvents(onEvent: (ev: { type: string; id?: number; name?: string }) => void) {
  const source = new EventSource('/api/events');
  source.onmessage = (msg) => onEvent(JSON.parse(msg.data));
  return () => source.close();
}
