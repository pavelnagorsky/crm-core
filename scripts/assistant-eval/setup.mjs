// Builds the local test salon of the eval set and the connections of one run.
// node scripts/assistant-eval/setup.mjs   (the crm-core API must run locally on the same database)
// Re-runnable: removes the previous copy of the salon first. Remove it at the end with teardown.mjs.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { seed } from '../seed/seeds/barbershop-centralniy.mjs';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { ANSWERS_FILE, CALLS_FILE, localPrisma, writeState } from './lib/env.mjs';
import { EVAL_BRAND, EVAL_LOCATION, EVAL_OWNER, applyFixtures } from './lib/fixtures.mjs';
import { QUESTIONS } from './questions.mjs';

const TOKEN_TTL_S = 6 * 3600;

const prisma = localPrisma();
try {
  const owner = await prisma.user.upsert({
    where: { email: EVAL_OWNER.email },
    update: {},
    create: { ...EVAL_OWNER, emailVerifiedAt: new Date() },
  });
  const { brandId, locationId } = await seed(prisma, {
    brandName: EVAL_BRAND,
    ownerEmail: EVAL_OWNER.email,
    pageSlug: 'assistant-eval',
    bookingSlug: 'assistant-eval',
    withFiles: false,
  });
  await prisma.location.update({ where: { id: locationId }, data: EVAL_LOCATION });
  const fixtures = await applyFixtures(prisma, { brandId, locationId });
  // The seed writes visits and sales directly: the client activity read model (find_clients filters, «визитов ещё
  // не было») is filled by its subscriber in the app, so the backfill recomputes it for this brand.
  execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/client-activity-backfill.ts', brandId], {
    env: { ...process.env }, stdio: 'inherit',
  });

  const mcpUrl = (process.env.MCP_PUBLIC_URL ?? '').replace(/\/+$/, '');
  const secret = process.env.MCP_ACCESS_TOKEN_SECRET;
  if (!mcpUrl || !secret) throw new Error('MCP_PUBLIC_URL and MCP_ACCESS_TOKEN_SECRET are required');
  const now = new Date();
  const tokens = {};
  // One connection a question: the log and the limits of one question never mix with another.
  for (const q of QUESTIONS) {
    const id = randomUUID();
    await prisma.aiConnection.create({
      data: {
        id, userId: owner.id, kind: 'BRAND', brandId, level: q.level ?? 'WRITE',
        clientId: 'assistant-eval', clientName: 'Проверка ИИ', redirectHost: 'localhost',
        refreshTokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
        rotatedAt: now, refreshExpiresAt: new Date(now.getTime() + 86_400_000),
        locations: { create: [{ locationId }] },
      },
    });
    tokens[q.id] = jwt.sign({ sub: owner.id, cid: id }, secret, {
      algorithm: 'HS256', audience: mcpUrl, issuer: mcpUrl, expiresIn: TOKEN_TTL_S,
    });
  }
  // A run starts with an empty log; results.jsonl keeps the scores of earlier runs.
  rmSync(CALLS_FILE, { force: true });
  rmSync(ANSWERS_FILE, { force: true });
  writeState({ mcpUrl, brandId, locationId, ownerId: owner.id, createdAt: now.toISOString(), fixtures, tokens });
  console.log(`eval salon ${brandId}, location ${locationId}, ${QUESTIONS.length} connections`);
  console.log(JSON.stringify(fixtures, null, 1));
} finally {
  await prisma.$disconnect();
}
