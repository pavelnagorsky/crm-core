import { SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { DatabaseService } from '../../../../database/database.service.js';
import { swaggerConfig } from '../../../../config/swagger.config.js';
import { OPEN_OPERATIONS } from '../testing/open-operations.js';
import { blockedOperation } from '../utils/blocked-operation.js';
import { BLOCKED_OPERATIONS } from './blocked-operations.js';
import { KEEPS_OMITTED } from './keeps-omitted.js';

const REQUIRED_ENV = {
  ACCESS_TOKEN_SECRET: 'test-access-secret',
  REFRESH_TOKEN_SECRET: 'test-refresh-secret',
  EMAIL_TOKEN_SECRET: 'test-email-secret',
  BOOKING_CLIENT_TOKEN_SECRET: 'test-booking-client-secret',
  DOMAIN: 'https://klendo.test',
  MCP_PUBLIC_URL: 'https://mcp.klendo.test',
  MCP_ACCESS_TOKEN_SECRET: 'test-mcp-access-secret',
  SMS_CREDENTIALS_KEY: '0'.repeat(64),
};

const CHANGING_METHODS = ['post', 'put', 'patch', 'delete'] as const;

describe('Operations named by api_call', () => {
  beforeAll(() => {
    for (const [name, value] of Object.entries(REQUIRED_ENV)) {
      if (!process.env[name]) vi.stubEnv(name, value);
    }
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  // A renamed route would silently reopen a closed operation: every exact template must exist in the schema.
  it(
    'exist in the API schema, and every change is open or closed on purpose',
    { timeout: 300_000 },
    async () => {
      const { AppModule } = await import('../../../../app.module.js');
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DatabaseService)
        .useValue({})
        .compile();
      const app = module.createNestApplication();
      try {
        const document = SwaggerModule.createDocument(app, swaggerConfig);
        const missing = BLOCKED_OPERATIONS.filter((rule) => {
          const item = document.paths[rule.template];
          if (rule.prefix)
            return !Object.keys(document.paths).some(
              (path) =>
                path === rule.template || path.startsWith(`${rule.template}/`),
            );
          if (!item) return true;
          return rule.method !== '*' && !(rule.method.toLowerCase() in item);
        }).map((rule) => `${rule.method} ${rule.template}`);
        // Prefix rules for routes outside Swagger (metrics, webhooks, MCP RFC endpoints) are a safety net only.
        const optional = new Set([
          '* /metrics',
          '* /webhooks',
          '* /.well-known',
          '* /mcp',
          '* /oauth',
        ]);
        expect(
          Object.keys(KEEPS_OMITTED).filter(
            (path) => !document.paths[path]?.put,
          ),
        ).toEqual([]);
        expect(missing.filter((rule) => !optional.has(rule))).toEqual([]);
        const changes = Object.entries(document.paths).flatMap(([path, item]) =>
          CHANGING_METHODS.filter((method) => item[method]).map(
            (method) => `${method.toUpperCase()} ${path}`,
          ),
        );
        const open = changes.filter((change) => {
          const [method, path] = change.split(' ');
          return !blockedOperation(method, path);
        });
        expect(
          open.filter((change) => !OPEN_OPERATIONS.has(change)),
          'Decide whether the AI of a Klendo admin may do it: yes - testing/open-operations.ts, no - constants/blocked-operations.ts',
        ).toEqual([]);
        expect(
          [...OPEN_OPERATIONS].filter((change) => !open.includes(change)),
          'Closed, renamed or deleted: remove from testing/open-operations.ts',
        ).toEqual([]);
      } finally {
        await app.close();
      }
    },
  );
});
