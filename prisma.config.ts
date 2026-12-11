import { defineConfig } from 'prisma/config';
import { config } from 'dotenv';

// .env.local (dev machine only) wins over .env: migrations from a dev machine go to the local database.
config({ path: ['.env.local', '.env'] });

export default defineConfig({
  schema: 'src/database/schema.prisma',
  migrations: {
    path: 'src/database/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
