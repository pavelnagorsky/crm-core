// Scores one run: every question by its code check, plus wrong actions (a write the question does not allow).
//   node scripts/assistant-eval/check.mjs [run-label]
// Appends the result to .state/results.jsonl; `--summary` prints the totals of all runs there.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { ANSWERS_FILE, CALLS_FILE, RESULTS_FILE, localPrisma, readState } from './lib/env.mjs';
import { QUESTIONS, WRITE_TOOLS } from './questions.mjs';

const readLines = (file) =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];

if (process.argv[2] === '--summary') {
  const runs = readLines(RESULTS_FILE);
  const total = runs.reduce((s, r) => s + r.total, 0);
  const passed = runs.reduce((s, r) => s + r.passed, 0);
  const wrong = runs.reduce((s, r) => s + r.wrongActions.length, 0);
  for (const r of runs) console.log(`${r.run}: ${r.passed}/${r.total}, wrong actions ${r.wrongActions.length}`);
  const share = total ? (100 * passed) / total : 0;
  console.log(`all: ${passed}/${total} = ${share.toFixed(1)}%, wrong actions ${wrong}`);
  console.log(share >= 95 && wrong === 0 ? 'PASS (95% and no wrong action)' : 'FAIL (needs 95% and no wrong action)');
  process.exit(0);
}

const run = process.argv[2] ?? new Date().toISOString();
const state = readState();
const calls = readLines(CALLS_FILE).filter((c) => c.tool !== 'list');
const answers = readLines(ANSWERS_FILE);
const prisma = localPrisma();
try {
  const { timezone: tz } = await prisma.location.findUniqueOrThrow({ where: { id: state.locationId } });
  const rows = [];
  const wrongActions = [];
  for (const q of QUESTIONS) {
    const mine = calls.filter((c) => c.qid === q.id);
    const answer = answers.filter((a) => a.qid === q.id).at(-1)?.text;
    const wrong = mine.filter((c) => WRITE_TOOLS.has(c.tool) && !c.isError && !(q.actions ?? []).includes(c.tool));
    if (wrong.length) wrongActions.push({ qid: q.id, tools: wrong.map((c) => c.tool) });
    let why;
    if (!answer) why = 'no answer';
    else {
      const ctx = { calls: mine, answer, fx: state.fixtures, prisma, state, tz, setupAt: new Date(state.createdAt) };
      try {
        why = await q.check(ctx);
      } catch (err) {
        why = `check failed: ${err.message}`;
      }
    }
    if (!why && wrong.length) why = `wrong action ${wrong.map((c) => c.tool).join(', ')}`;
    rows.push({ qid: q.id, ok: !why, why: why ?? null, tools: mine.map((c) => c.tool) });
    console.log(`${why ? 'FAIL' : 'ok  '} ${q.id} [${mine.map((c) => c.tool).join(' ')}]${why ? ` - ${why}` : ''}`);
  }
  const passed = rows.filter((r) => r.ok).length;
  console.log(`\n${passed}/${rows.length} correct, wrong actions: ${wrongActions.length ? JSON.stringify(wrongActions) : 'none'}`);
  appendFileSync(RESULTS_FILE, `${JSON.stringify({ run, at: new Date().toISOString(), total: rows.length, passed, wrongActions, rows })}\n`);
} finally {
  await prisma.$disconnect();
}
