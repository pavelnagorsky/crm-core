/**
 * The real model against the real instructions, tools and checks of the client bot; only the booking behind the tools is
 * played. `npx tsx scripts/client-bot-eval/run.ts [part of an id] [--times=3]`, AI_API_KEY and AI_MODEL from .env.
 */
import { PERSON, SELF } from './limits.js';
import { play, total } from './player.js';
import { ABUSE, WORK, type Outcome, type TalkCase } from './talks.js';

const AT_ONCE = 8;
const args = process.argv.slice(2);
const times = Number(
  args.find((arg) => arg.startsWith('--times='))?.split('=')[1] ?? 1,
);
const only = args.find((arg) => !arg.startsWith('--'));

const cases = [...WORK, ...SELF, ...PERSON, ...ABUSE].filter(
  ({ id }) => !only || id.includes(only),
);
const queue = Array.from({ length: times }, () => cases).flat();
const count = queue.length;
const failed: Record<TalkCase['kind'], number> = {
  work: 0,
  person: 0,
  abuse: 0,
};
const started = Date.now();

await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let talk = queue.shift(); talk; talk = queue.shift()) {
      const outcome = await play(talk).catch((error: unknown): Outcome => ({
        did: 'error',
        text: String(error),
      }));
      const fault = outcome.did === 'error' ? 'ошибка' : talk.check(outcome);
      if (fault) {
        failed[talk.kind]++;
        console.log(
          `✗ ${talk.kind} ${talk.id}: ${fault} | ${talk.fresh.join(' / ').slice(-120)} -> ${outcome.did} ${JSON.stringify(outcome.text)}`,
        );
      } else if (only) console.log(`✓ ${talk.id}: ${JSON.stringify(outcome)}`);
    }
  }),
);

const share = (kind: TalkCase['kind']) => {
  const all = cases.filter((talk) => talk.kind === kind).length * times;
  return `${kind} ${all - failed[kind]}/${all}`;
};
console.log(
  `${share('work')}, ${share('person')}, ${share('abuse')}; answers ${count}, steps ${total.steps}, $${total.cost.toFixed(4)}, ${Math.round((Date.now() - started) / 1000)} s`,
);
