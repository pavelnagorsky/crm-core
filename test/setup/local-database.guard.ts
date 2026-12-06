import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * e2e specs write to a real database, and `app.e2e-spec.ts` boots the whole app, which reads
 * DATABASE_URL. Both must point at the local copy, never at stage or production: take
 * TEST_DATABASE_URL (env or `.env`), refuse any host but localhost, and use it as DATABASE_URL too.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function fromDotEnv(name: string): string | undefined {
  try {
    const line = readFileSync(resolve(process.cwd(), '.env'), 'utf8')
      .split(/\r?\n/)
      .find((row) => row.startsWith(`${name}=`));
    return line?.slice(name.length + 1).trim() || undefined;
  } catch {
    return undefined;
  }
}

const url = process.env.TEST_DATABASE_URL ?? fromDotEnv('TEST_DATABASE_URL');
if (!url) {
  throw new Error('e2e: set TEST_DATABASE_URL (env or .env) to the local database');
}
const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
if (!LOCAL_HOSTS.has(host)) {
  throw new Error(`e2e: TEST_DATABASE_URL must point at localhost, got ${host}`);
}
process.env.TEST_DATABASE_URL = url;
process.env.DATABASE_URL = url;

/**
 * The local database is a copy of stage with real client phones, emails and SMS connections, and
 * the booted app runs the queue workers. Nothing may leave this machine: email goes to a closed
 * local port (the send fails at once and the job is retried), and fetch refuses any host but
 * localhost, which covers the SMS gateways.
 */
process.env.CLIENT_NOTIFICATIONS_ENABLED = 'false';
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '9';
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const target = new URL(
    typeof input === 'string' || input instanceof URL ? input : input.url,
  );
  if (!LOCAL_HOSTS.has(target.hostname.replace(/^\[|\]$/g, '')))
    return Promise.reject(
      new Error(`e2e: outbound request blocked: ${target.host}`),
    );
  return realFetch(input, init);
};
