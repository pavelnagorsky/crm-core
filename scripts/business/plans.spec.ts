import { readdirSync } from 'node:fs';
import { mistakesOf } from './check.js';
import { buildPlan } from './generator.js';
import { readBusiness } from './schema.js';

const salons = new URL('salons/', import.meta.url);

/** The samples new salons are made from. A plan depends on the day it is made, so several days are tried. */
describe.each(readdirSync(salons))('plan of %s', (slug) => {
  const business = readBusiness(new URL(`${slug}/`, salons));

  it.each(['2026-12-28', '2027-07-31'])('has no mistakes on %s', (today) => {
    const from = `${new Date(Date.parse(`${today.slice(0, 7)}-01`) - 170 * 86_400_000).toISOString().slice(0, 7)}-01`;
    const plan = buildPlan(business, from, new Date(`${today}T12:00:00Z`));
    expect(mistakesOf(business, plan)).toEqual([]);
  }, 60_000);
});
