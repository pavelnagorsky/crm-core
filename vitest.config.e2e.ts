import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { projectRoot } from './vitest.root.js';

export default defineConfig({
  root: projectRoot,
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: projectRoot,
    include: ['**/*.e2e-spec.ts'],
    // Never let an e2e spec reach a remote database (see the guard).
    setupFiles: ['./test/setup/local-database.guard.ts'],
    // Real-database specs run inside one transaction with a 30s timeout; a cold database
    // connection alone can take longer than the default 5s per test.
    testTimeout: 30_000,
    // One file at a time: the specs share one database, some commit side by side and one measures
    // NOTIFY latency, which a parallel boot of the whole app pushes past its bound.
    fileParallelism: false,
  },
});
