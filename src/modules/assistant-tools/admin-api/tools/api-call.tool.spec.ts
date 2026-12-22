import { AiAccessLevel, AiConnectionKind, UserRole } from '@prisma/client';
import { OpenAPIObject } from '@nestjs/swagger';
import { OpenApiDocumentStore } from '../../../../shared/openapi/openapi-document.store.js';
import { tokenPayload } from '../../../auth/testing/factories/token-payload.factory.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { ApiCallResponse } from '../interfaces/api-call-response.interface.js';
import { AdminApiClient } from '../services/admin-api-client.service.js';
import { OpenApiOperationsService } from '../services/openapi-operations.service.js';
import { ApiCallTool } from './api-call.tool.js';

const UUID = '0b9c0f9e-1111-4111-8111-111111111111';
const uuidParam = (name: string) => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
});
const document = {
  openapi: '3.0.0',
  info: { title: 't', version: '1' },
  paths: {
    '/brands/{brandId}': {
      get: {
        summary: 'Get brand',
        parameters: [uuidParam('brandId')],
        responses: {},
      },
      delete: {
        summary: 'Delete brand',
        parameters: [uuidParam('brandId')],
        responses: {},
      },
    },
    '/brands/{brandId}/export': {
      get: { parameters: [uuidParam('brandId')], responses: {} },
    },
    '/auth/login': { post: { responses: {} } },
  },
} as unknown as OpenAPIObject;

function setup(response: Partial<ApiCallResponse> = {}) {
  const store = new OpenApiDocumentStore();
  store.set(document);
  const client = {
    send: vi.fn(async (_request: unknown) => ({
      status: 200,
      contentType: 'application/json',
      json: { isSuccess: true, responseValue: { id: UUID, name: 'Локон' } },
      size: 10,
      ...response,
    })),
  };
  const tool = new ApiCallTool(
    new OpenApiOperationsService(store),
    client as unknown as AdminApiClient,
  );
  const ctx = {
    user: { ...tokenPayload(), sub: 'admin-1', role: UserRole.ADMIN },
    connectionId: 'c1',
    kind: AiConnectionKind.PLATFORM,
    level: AiAccessLevel.WRITE,
    clientName: 'Claude Code',
    locationIds: [],
    readableLocationIds: [],
    now: new Date(),
  } as ToolRunContext;
  return { tool, client, ctx };
}

describe('ApiCallTool', () => {
  it('calls the API as the admin and returns responseValue', async () => {
    const { tool, client, ctx } = setup();
    const result = await tool.run(
      {
        method: 'GET',
        path: '/brands/{brandId}',
        params: { brandId: UUID },
        query: { include: ['a', 'b'] },
      },
      ctx,
    );
    expect(result.text).toBe(`Статус 200.\n{"id":"${UUID}","name":"Локон"}`);
    expect(result.details).toContain('GET /brands/{brandId}');
    const sent = client.send.mock.calls[0]?.[0] as {
      path: string;
      userId: string;
      query: URLSearchParams;
    };
    expect(sent.path).toBe(`/brands/${UUID}`);
    expect(sent.userId).toBe('admin-1');
    expect(sent.query.toString()).toBe('include=a&include=b');
  });

  it.each([
    ['DELETE', '/brands/{brandId}', { brandId: UUID }],
    ['POST', '/auth/login', {}],
  ] as const)('refuses the closed %s %s', async (method, path, params) => {
    const { tool, client, ctx } = setup();
    const result = await tool.run({ method, path, params }, ctx);
    expect(result).toMatchObject({ isError: true, errorCode: 'API_BLOCKED' });
    expect(client.send).not.toHaveBeenCalled();
  });

  it('refuses an operation outside the schema and bad params', async () => {
    const { tool, client, ctx } = setup();
    expect(
      (
        await tool.run(
          {
            method: 'GET',
            path: '/brands/{brandId}/../auth/login',
            params: { brandId: UUID },
          },
          ctx,
        )
      ).errorCode,
    ).toBe('API_UNKNOWN_OPERATION');
    expect(
      (
        await tool.run(
          {
            method: 'GET',
            path: '/brands/{brandId}',
            params: { brandId: '%2e%2e' },
          },
          ctx,
        )
      ).errorCode,
    ).toBe('API_BAD_PARAMS');
    expect(client.send).not.toHaveBeenCalled();
  });

  it('passes an API error with its code', async () => {
    const { tool, ctx } = setup({
      status: 409,
      json: {
        isSuccess: false,
        responseCode: 'BRAND_NAME_EXISTS',
        responseMessage: 'exists',
        responseValue: null,
      },
    });
    const result = await tool.run(
      { method: 'GET', path: '/brands/{brandId}', params: { brandId: UUID } },
      ctx,
    );
    expect(result).toMatchObject({ isError: true, errorCode: 'HTTP_409' });
    expect(result.text).toContain('"code":"BRAND_NAME_EXISTS"');
  });

  it('cuts a long answer and never passes a file', async () => {
    const long = setup({
      json: { isSuccess: true, responseValue: 'x'.repeat(60_000) },
    });
    const cut = await long.tool.run(
      { method: 'GET', path: '/brands/{brandId}', params: { brandId: UUID } },
      long.ctx,
    );
    expect(cut.text).toContain('[Ответ обрезан');
    expect(cut.text.length).toBeLessThan(51_000);
    const file = setup({
      json: null,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: 2048,
    });
    const xlsx = await file.tool.run(
      {
        method: 'GET',
        path: '/brands/{brandId}/export',
        params: { brandId: UUID },
      },
      file.ctx,
    );
    expect(xlsx.text).toContain('2048 байт');
  });
});

describe('AdminApiClient', () => {
  it('never leaves the loopback origin', async () => {
    const client = new AdminApiClient(
      { issueShortAccessToken: vi.fn() } as never,
      { get: () => 3000 } as never,
    );
    await expect(
      client.send({
        method: 'GET',
        path: '//evil.com/x',
        query: new URLSearchParams(),
        userId: 'u',
      }),
    ).rejects.toThrow(/left the API/);
  });
});
