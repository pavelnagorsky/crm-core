import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPrismaClient } from '../../seed/lib/db.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const EVAL_DIR = resolve(here, '..');
/** Run files: tokens, the call log, answers. Never in git. */
export const STATE_DIR = resolve(EVAL_DIR, '.state');
export const STATE_FILE = resolve(STATE_DIR, 'state.json');
export const CALLS_FILE = resolve(STATE_DIR, 'calls.jsonl');
export const ANSWERS_FILE = resolve(STATE_DIR, 'answers.jsonl');
export const RESULTS_FILE = resolve(STATE_DIR, 'results.jsonl');

/** The test salon lives only in a local database: anything else stops the script. */
export function localPrisma() {
  const prisma = createPrismaClient();
  const host = new URL(process.env.DATABASE_URL).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error(`assistant-eval runs only on a local database, got ${host}`);
  return prisma;
}

export function readState() {
  if (!existsSync(STATE_FILE)) throw new Error('No run: start with node scripts/assistant-eval/setup.mjs');
  return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
}

export function writeState(state) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
}
