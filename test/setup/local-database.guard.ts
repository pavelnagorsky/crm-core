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
