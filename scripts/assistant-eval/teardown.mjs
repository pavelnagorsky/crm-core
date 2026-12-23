// Removes the test salon, its connections and the fake owner. node scripts/assistant-eval/teardown.mjs
import { removePrevious } from '../seed/seeds/barbershop-centralniy.mjs';
import { localPrisma } from './lib/env.mjs';
import { EVAL_BRAND, EVAL_OWNER } from './lib/fixtures.mjs';

const prisma = localPrisma();
try {
  const owner = await prisma.user.findUnique({ where: { email: EVAL_OWNER.email } });
  if (owner) {
    await removePrevious(prisma, null, owner.id, EVAL_BRAND);
    await prisma.user.delete({ where: { id: owner.id } });
  }
  console.log('eval salon removed');
} finally {
  await prisma.$disconnect();
}
