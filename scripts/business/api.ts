import { pause } from './lib/pause.js';

/** A refused request, with the code the CRM answered. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly route: string;
  readonly payload: unknown;

  constructor(status: number, code: string, route: string, payload: unknown) {
    super(`${route}: ${status} ${code} ${JSON.stringify(payload ?? '').slice(0, 600)}`);
    this.status = status;
    this.code = code;
    this.route = route;
    this.payload = payload;
  }
}

/** The moment and the run a usual cabinet request belongs to. */
export interface HistoryMoment {
  at: string;
  runId: string;
}

const TOKEN_LIFE_MS = 90 * 60_000;
const ATTEMPTS = 6;

/** HTTP client of the business scripts: sign-in, a new sign-in when the token is old, retries of temporary errors. */
export class Api {
  private token = '';
  private signedInAt = 0;

  private readonly origin: string;
  private readonly email: string;
  private readonly password: string;

  constructor(origin: string, email: string, password: string) {
    this.origin = origin;
    this.email = email;
    this.password = password;
  }

  get<T = any>(path: string, query: Record<string, string | number | boolean | string[]> = {}): Promise<T> {
    const search = new URLSearchParams(
      Object.entries(query).flatMap(([key, value]) => [value].flat().map((one) => [key, String(one)])),
    ).toString();
    return this.send<T>('GET', search ? `${path}?${search}` : path);
  }

  /** A long check of the server: asked once, a repeat would only start it again. */
  getOnce<T = any>(path: string): Promise<T> {
    return this.send<T>('GET', path, undefined, undefined, 1);
  }

  post<T = any>(path: string, body: unknown = {}, history?: HistoryMoment): Promise<T> {
    return this.send<T>('POST', path, body, history);
  }

  put<T = any>(path: string, body: unknown): Promise<T> {
    return this.send<T>('PUT', path, body);
  }

  patch<T = any>(path: string, body: unknown): Promise<T> {
    return this.send<T>('PATCH', path, body);
  }

  delete<T = any>(path: string): Promise<T> {
    return this.send<T>('DELETE', path);
  }

  upload<T = any>(path: string, name: string, content: Uint8Array<ArrayBuffer>, type: string): Promise<T> {
    const form = new FormData();
    form.set('file', new Blob([content], { type }), name);
    return this.send<T>('POST', path, form);
  }

  /** Every item of a list that comes in pages. */
  async all<T = any>(path: string, query: Record<string, string | number | boolean> = {}): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; ; page += 1) {
      const answer = await this.get<{ items: T[]; totalPages?: number }>(path, { ...query, page, pageSize: 100 });
      items.push(...answer.items);
      if (answer.items.length < 100) return items;
    }
  }

  /** A temporary failure is repeated with the same body: every create that matters carries its own key. */
  private async send<T>(method: string, path: string, body?: unknown, history?: HistoryMoment, attempts = ATTEMPTS): Promise<T> {
    if (Date.now() - this.signedInAt > TOKEN_LIFE_MS) await this.signIn();
    for (let attempt = 1; ; attempt += 1) {
      const isForm = body instanceof FormData;
      const response = await fetch(this.origin + path, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(body !== undefined && !isForm && { 'Content-Type': 'application/json' }),
          ...(history && { 'x-history-at': history.at, 'x-history-run': history.runId }),
        },
        body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      }).catch((error: unknown) => {
        if (attempt === attempts) throw error;
        return null;
      });
      if (response) {
        const text = await response.text();
        const json = text.startsWith('{') ? JSON.parse(text) : null;
        if (response.ok) return (json?.responseValue ?? json) as T;
        const isTemporary = response.status === 429 || response.status >= 502;
        if (!isTemporary || attempt === attempts)
          throw new ApiError(response.status, json?.responseCode ?? '', `${method} ${path}`, json?.responseValue ?? json?.responseMessage);
      }
      await pause(1000 * 2 ** attempt);
    }
  }

  private async signIn(attempt = 1): Promise<void> {
    const response = await fetch(`${this.origin}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: this.email, password: this.password }),
    });
    // Several runs in a row reach the limit of sign-ins.
    if (response.status === 429 && attempt < ATTEMPTS) {
      await pause(1000 * 2 ** attempt);
      return this.signIn(attempt + 1);
    }
    if (!response.ok) throw new Error(`Не удалось войти как ${this.email}: ${response.status}`);
    this.token = (await response.json()).responseValue.accessToken;
    this.signedInAt = Date.now();
  }
}
