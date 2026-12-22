import { EventEmitter } from 'node:events';
import { request } from 'node:https';
import { PassThrough } from 'node:stream';
import { createTestCache } from '../../../shared/cache/testing/create-test-cache.js';
import { CimdFetcher } from './cimd-fetcher.service.js';

vi.mock('node:https', () => ({ request: vi.fn() }));

const CLIENT_ID = 'https://chatgpt.com/.well-known/oauth-client.json';
const document = {
  client_id: CLIENT_ID,
  client_name: 'ChatGPT',
  redirect_uris: ['https://chatgpt.com/connector/oauth/callback'],
};

/** A fake https exchange: the request answers with this status, headers and body chunks. */
function answer(
  status: number,
  headers: Record<string, string>,
  chunks: (string | Buffer)[],
) {
  const options: unknown[] = [];
  vi.mocked(request).mockImplementation(((
    opts: unknown,
    onResponse: (res: unknown) => void,
  ) => {
    options.push(opts);
    const req = new EventEmitter() as EventEmitter & {
      end: () => void;
      destroy: (e?: Error) => void;
    };
    req.destroy = (error?: Error) => {
      if (error) req.emit('error', error);
      req.emit('close');
    };
    req.end = () => {
      const res = Object.assign(new PassThrough(), {
        statusCode: status,
        headers,
      });
      onResponse(res);
      for (const chunk of chunks) res.write(chunk);
      res.end();
    };
    return req;
  }) as unknown as typeof request);
  return options;
}

describe('CimdFetcher', () => {
  let fetcher: CimdFetcher;
  beforeEach(() => {
    fetcher = new CimdFetcher(createTestCache());
  });

  it('downloads a document from port 443 with the pinning lookup and no redirects', async () => {
    const options = answer(200, { 'content-type': 'application/json' }, [
      JSON.stringify(document),
    ]);
    await expect(fetcher.fetch(CLIENT_ID)).resolves.toMatchObject({
      clientName: 'ChatGPT',
      redirectUris: document.redirect_uris,
    });
    expect(options[0]).toMatchObject({
      port: 443,
      hostname: 'chatgpt.com',
      agent: false,
    });
    expect((options[0] as { lookup: unknown }).lookup).toEqual(
      expect.any(Function),
    );
  });

  it('refuses a redirect instead of following it', async () => {
    answer(302, { location: 'https://169.254.169.254/' }, []);
    await expect(fetcher.fetch(CLIENT_ID)).rejects.toThrow('answered 302');
  });

  it('refuses a document larger than 64 KB', async () => {
    answer(200, { 'content-type': 'application/json' }, [
      Buffer.alloc(40 * 1024, 32),
      Buffer.alloc(40 * 1024, 32),
    ]);
    await expect(fetcher.fetch(CLIENT_ID)).rejects.toThrow('larger than');
  });

  it('refuses a document that is not JSON', async () => {
    answer(200, { 'content-type': 'text/html' }, ['<html>']);
    await expect(fetcher.fetch(CLIENT_ID)).rejects.toThrow('application/json');
  });

  it('accepts a loopback http redirect address', () => {
    const local = { ...document, redirect_uris: ['http://127.0.0.1:33418/cb'] };
    expect(
      CimdFetcher.check(
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(local),
        },
        CLIENT_ID,
        0,
      ).redirectUris,
    ).toEqual(local.redirect_uris);
  });

  it('keeps a document only as long as its cache headers allow, at most a day', () => {
    const ok = (headers: Record<string, string>) =>
      CimdFetcher.check(
        {
          status: 200,
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify(document),
        },
        CLIENT_ID,
        0,
      ).expiresAt;
    expect(ok({ 'cache-control': 'max-age=600' })).toBe(600_000);
    expect(ok({ 'cache-control': 'max-age=999999' })).toBe(86_400_000);
    expect(ok({ 'cache-control': 'no-store' })).toBe(0);
    expect(ok({})).toBe(0);
  });

  it.each([
    [{ ...document, client_id: 'https://evil.example/client.json' }, 'differs'],
    [{ ...document, client_name: ' ' }, 'client_name'],
    [{ ...document, redirect_uris: [] }, 'redirect_uris'],
    [{ client_id: CLIENT_ID, client_name: 'X' }, 'redirect_uris'],
    [
      { ...document, redirect_uris: ["javascript:fetch('//evil/')//"] },
      'not allowed',
    ],
    [
      { ...document, redirect_uris: ['data:text/html,<script>1</script>'] },
      'not allowed',
    ],
    [{ ...document, redirect_uris: ['http://evil.example/cb'] }, 'not allowed'],
    [
      {
        ...document,
        redirect_uris: [document.redirect_uris[0], 'javascript:alert(1)'],
      },
      'not allowed',
    ],
  ])('refuses a document %#', (body, message) => {
    expect(() =>
      CimdFetcher.check(
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
        CLIENT_ID,
        0,
      ),
    ).toThrow(message);
  });

  it.each([
    'http://chatgpt.com/client.json',
    'https://chatgpt.com:8443/client.json',
    'https://chatgpt.com/',
    'https://user:pw@chatgpt.com/client.json',
    'https://chatgpt.com/client.json#x',
    'https://127.0.0.1/client.json',
    'https://[::1]/client.json',
    'https://10.0.0.1/client.json',
  ])(
    'refuses the client_id address %s before any download',
    async (clientId) => {
      vi.mocked(request).mockClear();
      await expect(fetcher.fetch(clientId)).rejects.toThrow();
      expect(request).not.toHaveBeenCalled();
    },
  );
});
