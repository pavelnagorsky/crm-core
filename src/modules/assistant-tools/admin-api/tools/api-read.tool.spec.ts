import { OpenAPIObject } from '@nestjs/swagger';
import { OpenApiDocumentStore } from '../../../../shared/openapi/openapi-document.store.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { AdminApiClient } from '../services/admin-api-client.service.js';
import { AdminApiService } from '../services/admin-api.service.js';
import { OpenApiOperationsService } from '../services/openapi-operations.service.js';
import { ApiReadTool } from './api-read.tool.js';

const document = {
  openapi: '3.0.0',
  info: { title: 't', version: '1' },
  paths: {
    '/admin/brands': {
      get: {
        parameters: [
          { name: 'search', in: 'query', schema: {} },
          // As the pagination of every list: required in the schema, but the API fills it.
          {
            name: 'page',
            in: 'query',
            required: true,
            schema: { type: 'number', default: 1 },
          },
        ],
        responses: {},
      },
    },
  },
} as unknown as OpenAPIObject;

function setup() {
  const store = new OpenApiDocumentStore();
  store.set(document);
  const send = vi.fn(async () => ({
    status: 200,
    contentType: 'application/json',
    json: { isSuccess: true, responseValue: [] },
    size: 2,
  }));
  const tool = new ApiReadTool(
    new AdminApiService(new OpenApiOperationsService(store), {
      send,
    } as unknown as AdminApiClient),
  );
  const read = (path: string, query: Record<string, string>) =>
    tool.run({ path, query }, { user: { sub: 'admin-1' } } as ToolRunContext);
  return { read, send };
}

describe('ApiReadTool', () => {
  it('reads with a filter of the operation', async () => {
    const { read } = setup();
    expect((await read('/admin/brands', { search: 'Локон' })).text).toBe(
      'Статус 200.\n[]',
    );
  });

  it('refuses a filter the API would drop: the whole list would look filtered', async () => {
    const { read, send } = setup();
    expect(await read('/admin/brands', { name: 'Локон' })).toMatchObject({
      errorCode: 'API_BAD_BODY',
      text: expect.stringContaining('query.name: такого параметра нет'),
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('refuses an unknown operation', async () => {
    expect(await setup().read('/admin/none', {})).toMatchObject({
      errorCode: 'API_UNKNOWN_OPERATION',
    });
  });
});
