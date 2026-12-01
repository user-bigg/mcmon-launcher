import { describe, expect, it, vi, type Mock } from 'vitest';
import { MemoryCache } from './cache';
import { SiteHttp } from './http';

const BASE = 'https://mc-mon.ru/api/launcher/v1';
const LIMIT = 8;

interface Request {
  url: string;
  answer: (response: Response) => void;
  fail: (error: Error) => void;
}

interface Built {
  http: SiteHttp;
  requests: Request[];
  fetch: Mock<(url: string) => Promise<Response>>;
}

function setup(): Built {
  const requests: Request[] = [];
  const fetch = vi.fn(
    (url: string): Promise<Response> =>
      new Promise<Response>((answer, fail) => {
        requests.push({ url, answer, fail });
      }),
  );
  const http = new SiteHttp({
    base: BASE,
    fetch,
    headers: (): Promise<Record<string, string>> => Promise.resolve({}),
    cache: new MemoryCache(),
    now: (): number => 1_000_000,
    sleep: (): Promise<void> => Promise.resolve(),
    log: vi.fn(),
    retryDelaysMs: [],
  });
  return { http, requests, fetch };
}

const card = {
  parse: (body: unknown): unknown => body,
  fallbackTtlMs: 5000,
  lane: 'cards' as const,
};

function askCards(http: SiteHttp, count: number): ReturnType<SiteHttp['get']>[] {
  return Array.from({ length: count }, (_, index) =>
    http.get(`/servers/${String(index + 1)}`, undefined, card),
  );
}

async function settle(): Promise<void> {
  await new Promise((done) => setImmediate(done));
}

function reply(status = 200, headers: Record<string, string> = {}): Response {
  return new Response(status === 200 ? '{"n":1}' : 'Слишком много запросов', { status, headers });
}

describe('server cards on the wire', () => {
  it('at most eight at once, and the newest waiting card goes first', async () => {
    const { http, requests } = setup();
    const answers = askCards(http, 20);
    await settle();
    expect(requests).toHaveLength(LIMIT);
    requests[0]?.answer(reply());
    await settle();
    expect(requests).toHaveLength(LIMIT + 1);
    expect(requests[LIMIT]?.url).toBe(`${BASE}/servers/20`);
    for (let index = 1; index < 20; index += 1) {
      requests[index]?.answer(reply());
      await settle();
    }
    const results = await Promise.all(answers);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(requests).toHaveLength(20);
  });

  it('other requests do not wait for cards', async () => {
    const { http, requests } = setup();
    void askCards(http, 20);
    await settle();
    void http.get('/meta', undefined, { parse: card.parse, fallbackTtlMs: 5000 });
    await settle();
    expect(requests.at(-1)?.url).toBe(`${BASE}/meta`);
  });

  it('a plain-text 429 ends the waiting cards without asking for them', async () => {
    const { http, requests, fetch } = setup();
    const answers = askCards(http, 20);
    await settle();
    requests[0]?.answer(
      reply(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '5' }),
    );
    await settle();
    expect(fetch).toHaveBeenCalledTimes(LIMIT);
    expect(await answers[19]).toEqual({
      ok: false,
      error: { code: 'rate-limited', status: 429, retryAfterS: 5 },
    });
  });

  it('a dead network ends the waiting cards, and a later card is asked for again', async () => {
    const { http, requests } = setup();
    const answers = askCards(http, 20);
    await settle();
    for (const request of [...requests]) {
      request.fail(new TypeError('net::ERR_INTERNET_DISCONNECTED'));
    }
    const results = await Promise.all(answers);
    expect(results.every((result) => !result.ok && result.error.code === 'offline')).toBe(true);
    expect(requests).toHaveLength(LIMIT);
    void askCards(http, 20);
    await settle();
    expect(requests).toHaveLength(2 * LIMIT);
  });

  it('a missing server does not stop the others', async () => {
    const { http, requests } = setup();
    void askCards(http, 9);
    await settle();
    requests[0]?.answer(reply(404));
    await settle();
    expect(requests).toHaveLength(LIMIT + 1);
  });
});
