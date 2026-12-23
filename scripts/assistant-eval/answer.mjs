// The final answer of a model to one question, read from stdin so any text passes as is.
//   node scripts/assistant-eval/answer.mjs <question-id> <<'END'
//   ...answer...
//   END
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { ANSWERS_FILE, STATE_DIR, readState } from './lib/env.mjs';

const qid = process.argv[2];
if (!qid || !readState().tokens[qid]) {
  console.error('usage: answer.mjs <question-id> < answer.txt');
  process.exit(2);
}
const text = readFileSync(0, 'utf8').trim();
if (!text) {
  console.error('empty answer');
  process.exit(2);
}
mkdirSync(STATE_DIR, { recursive: true });
appendFileSync(ANSWERS_FILE, `${JSON.stringify({ at: new Date().toISOString(), qid, text })}\n`);
console.log('saved');
