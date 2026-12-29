import { globSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const SRC = join(import.meta.dirname, '../../../..');
const PROVIDERS = 'modules/billing/payments/providers';
const LIST = 'modules/billing/payments/online/online-providers.module.ts';

/** What makes another payment provider a matter of one folder and one line. */
describe('names of the payment providers', () => {
  const names = globSync(`${PROVIDERS}/*/*.module.ts`, { cwd: SRC }).map(
    (file) => basename(dirname(file)),
  );

  it('live in their folders and in the list only', () => {
    expect(names).toContain('bepaid');
    const name = new RegExp(names.join('|'), 'i');
    const strangers = globSync('**/*.{ts,prisma,sql,json,hbs}', { cwd: SRC })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => !file.startsWith(`${PROVIDERS}/`) && file !== LIST)
      .filter((file) => name.test(readFileSync(join(SRC, file), 'utf8')));
    expect(strangers).toEqual([
      'modules/billing/payments/online/provider-names.spec.ts',
    ]);
    // Reads every file of the project.
  }, 60_000);
});
