import { OpenAPIObject } from '@nestjs/swagger';
import { OpenApiDocumentStore } from '../../../../shared/openapi/openapi-document.store.js';
import { ApiCallResponse } from '../interfaces/api-call-response.interface.js';
import { AdminApiClient } from './admin-api-client.service.js';
import { OpenApiOperationsService } from './openapi-operations.service.js';
import { AdminApiService } from './admin-api.service.js';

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
    '/brands/{brandId}/count': {
      post: { parameters: [uuidParam('brandId')], responses: {} },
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
  const api = new AdminApiService(
    new OpenApiOperationsService(store),
    client as unknown as AdminApiClient,
  );
  return { api, client };
}

describe('AdminApiService', () => {
  it('calls the API as the admin and returns responseValue', async () => {
    const { api, client } = setup();
    const result = await api.call(
      {
        method: 'GET',
        path: '/brands/{brandId}',
        params: { brandId: UUID },
        query: { include: ['a', 'b'] },
      },
      'admin-1',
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
    const { api, client } = setup();
    const result = await api.call({ method, path, params }, 'admin-1');
    expect(result).toMatchObject({ isError: true, errorCode: 'API_BLOCKED' });
    expect(client.send).not.toHaveBeenCalled();
  });

  it('refuses an operation outside the schema and bad params', async () => {
    const { api, client } = setup();
    expect(
      (
        await api.call(
          {
            method: 'GET',
            path: '/brands/{brandId}/../auth/login',
            params: { brandId: UUID },
          },
          'admin-1',
        )
      ).errorCode,
    ).toBe('API_UNKNOWN_OPERATION');
    expect(
      (
        await api.call(
          {
            method: 'GET',
            path: '/brands/{brandId}',
            params: { brandId: '%2e%2e' },
          },
          'admin-1',
        )
      ).errorCode,
    ).toBe('API_BAD_PARAMS');
    expect(client.send).not.toHaveBeenCalled();
  });

  it('keeps a short answer of a change for the person, never a whole record', async () => {
    const change = async (responseValue: unknown) => {
      const { api } = setup({ json: { isSuccess: true, responseValue } });
      const path = '/brands/{brandId}/count';
      return (
        await api.call(
          { method: 'POST', path, params: { brandId: UUID } },
          'admin-1',
        )
      ).notice;
    };
    expect(await change({ count: 12, dryRun: true })).toBe(
      'count: 12, dryRun: true',
    );
    expect(await change({ id: UUID, plan: { name: 'Стандарт' } })).toBe(
      undefined,
    );
    expect(await change(null)).toBe(undefined);
  });

  it('gives no signed link to a private file', async () => {
    const file = { name: 'a.png', url: 'https://s3', urlExpiresAt: 'soon' };
    const { api } = setup({
      json: {
        isSuccess: true,
        responseValue: { files: [file], url: 'https://salon.test' },
      },
    });
    const { text } = await api.call(
      { method: 'GET', path: '/brands/{brandId}', params: { brandId: UUID } },
      'admin-1',
    );
    expect(text).not.toContain('https://s3');
    expect(text).toContain('https://salon.test');
  });

  it('passes an API error with its code', async () => {
    const { api } = setup({
      status: 409,
      json: {
        isSuccess: false,
        responseCode: 'BRAND_NAME_EXISTS',
        responseMessage: 'exists',
        responseValue: null,
      },
    });
    const result = await api.call(
      { method: 'GET', path: '/brands/{brandId}', params: { brandId: UUID } },
      'admin-1',
    );
    expect(result).toMatchObject({ isError: true, errorCode: 'HTTP_409' });
    expect(result.text).toContain('"code":"BRAND_NAME_EXISTS"');
  });

  it('cuts a long answer and never passes a file', async () => {
    const long = setup({
      json: { isSuccess: true, responseValue: 'x'.repeat(60_000) },
    });
    const cut = await long.api.call(
      { method: 'GET', path: '/brands/{brandId}', params: { brandId: UUID } },
      'admin-1',
    );
    expect(cut.text).toContain('[Ответ обрезан');
    expect(cut.text.length).toBeLessThan(51_000);
    const file = setup({
      json: null,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: 2048,
    });
    const xlsx = await file.api.call(
      {
        method: 'GET',
        path: '/brands/{brandId}/export',
        params: { brandId: UUID },
      },
      'admin-1',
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
