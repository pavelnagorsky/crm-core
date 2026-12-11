import { config } from 'dotenv';

/**
 * `.env.local` (dev machine only, never committed) wins over `.env`: it points a local run at the local
 * database, so a plain `yarn start` or a Prisma command never reaches stage. Process env wins over both.
 */
config({ path: ['.env.local', '.env'] });
