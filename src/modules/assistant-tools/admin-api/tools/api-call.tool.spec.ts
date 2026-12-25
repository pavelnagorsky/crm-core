import { OpenAPIObject } from '@nestjs/swagger';
import { OpenApiDocumentStore } from '../../../../shared/openapi/openapi-document.store.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { AdminApiClient } from '../services/admin-api-client.service.js';
import { AdminApiService } from '../services/admin-api.service.js';
import { OpenApiOperationsService } from '../services/openapi-operations.service.js';
import { ApiCallTool } from './api-call.tool.js';

const BRAND = '0b9c0f9e-1111-4111-8111-111111111111';
const LOCATION = '0b9c0f9e-2222-4222-8222-222222222222';
const SERVICE = '0b9c0f9e-3333-4333-8333-333333333333';

const param = (name: string) => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
});
const json = (name: string) => ({
  content: {
    'application/json': { schema: { $ref: `#/components/schemas/${name}` } },
  },
});
const document = {
  openapi: '3.0.0',
  info: { title: 't', version: '1' },
  paths: {
    '/brands/{brandId}': {
      delete: { summary: 'Delete brand', parameters: [param('brandId')] },
    },
    '/brands/{brandId}/locations': {
      post: {
        summary: 'Create a location',
        parameters: [param('brandId')],
        requestBody: json('LocationDto'),
      },
    },
    '/locations/{locationId}/services/{serviceId}': {
      parameters: [param('locationId'), param('serviceId')],
      get: { summary: 'Get a service' },
      patch: { summary: 'Update a service', requestBody: json('ServiceDto') },
      put: { summary: 'Save a service', requestBody: json('WholeServiceDto') },
      delete: { summary: 'Delete a service' },
    },
    '/locations/{locationId}/services/{serviceId}/archive': {
      post: {
        summary: 'Archive a service',
        parameters: [param('locationId'), param('serviceId')],
      },
    },
    '/locations/{locationId}/services/{id}/prices': {
      put: {
        summary: 'Save prices',
        parameters: [param('locationId'), param('id')],
      },
    },
    '/brands/{brandId}/policies/{role}': {
      delete: {
        summary: 'Reset a role',
        parameters: [
          param('brandId'),
          {
            name: 'role',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['OWNER', 'STAFF'] },
          },
        ],
      },
    },
    '/locations/{locationId}/product-import': {
      post: {
        summary: 'Import products',
        parameters: [param('locationId')],
        requestBody: { content: { 'multipart/form-data': {} } },
      },
    },
  },
  components: {
    schemas: {
      LocationDto: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' } },
      },
      WholeServiceDto: {
        type: 'object',
        required: ['name', 'price'],
        properties: {
          name: { type: 'string' },
          price: { type: 'number' },
          staff: { type: 'array', items: { type: 'string' } },
          imageFileId: { type: 'string' },
        },
      },
      ServiceDto: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          price: { type: 'number' },
          note: { type: 'string', nullable: true },
        },
      },
    },
  },
} as unknown as OpenAPIObject;

function setup() {
  const store = new OpenApiDocumentStore();
  store.set(document);
  const send = vi.fn(async (_request: { method: string; body?: unknown }) => ({
    status: 200,
    contentType: 'application/json',
    json: {
      isSuccess: true,
      responseValue: {
        name: 'Стрижка',
        price: 40,
        note: null,
        staff: [{ id: 's' }],
      },
    },
    size: 10,
  }));
  const tool = new ApiCallTool(
    new AdminApiService(new OpenApiOperationsService(store), {
      send,
    } as unknown as AdminApiClient),
    { findById: async () => ({ name: 'Локон' }) } as never,
    {
      findWithBrand: async () => ({
        name: 'Центр',
        brand: { name: 'Локон' },
      }),
    } as never,
  );
  const preview = (input: Parameters<ApiCallTool['preview']>[0]) =>
    tool.preview(input, { user: { sub: 'admin-1' } } as ToolRunContext);
  const run = (input: Parameters<ApiCallTool['run']>[0]) =>
    tool.run(input, {
      user: { sub: 'admin-1' },
      idempotencyKey: 'action-1',
    } as ToolRunContext);
  return { preview, run, send };
}

const service = {
  path: '/locations/{locationId}/services/{serviceId}',
  params: { locationId: LOCATION, serviceId: SERVICE },
};

describe('ApiCallTool: the card of a change', () => {
  it('shows only what changes, with the old value, and whose it is', async () => {
    const { preview, send } = setup();
    expect(
      await preview({
        ...service,
        method: 'PATCH',
        body: { name: 'Стрижка', price: 45 },
        purpose: 'Поднять цену стрижки',
      }),
    ).toEqual({
      preview: {
        titles: {
          ask: 'Выполнить?',
          done: 'Выполнено',
          notDone: 'Не выполнено',
        },
        subject: 'Стрижка',
        when: null,
        changes: [{ label: 'price', value: '40 → 45' }],
        lines: [
          'Update a service: PATCH /locations/{locationId}/services/{serviceId}',
          `serviceId: ${SERVICE}`,
        ],
        quote: 'ИИ поясняет: Поднять цену стрижки',
        place: 'Локон, Центр',
        notice: null,
        confirm: [{ label: 'Выполнить', danger: false }],
        drop: 'Не делать',
        other: null,
      },
      pinned: { shown: ['Стрижка', 'price: 40 → 45'] },
    });
    // Nothing is written before the press.
    expect(send.mock.calls.map(([{ method }]) => method)).toEqual(['GET']);
  });

  it('sends a whole record of a PUT and says what may be lost', async () => {
    expect(
      await setup().preview({ ...service, method: 'PUT', body: { price: 45 } }),
    ).toMatchObject({
      preview: {
        changes: [{ label: 'price', value: '40 → 45' }],
        lines: [
          expect.anything(),
          expect.anything(),
          'Могут стереться, их нет в запросе: staff.',
          'Не видно, что там сейчас, и может стереться: imageFileId.',
        ],
      },
    });
  });

  it('warns about a deletion and names what is deleted', async () => {
    expect(
      await setup().preview({ ...service, method: 'DELETE' }),
    ).toMatchObject({
      preview: {
        titles: { ask: 'Удалить?' },
        subject: 'Стрижка',
        changes: [],
        confirm: [{ label: 'Удалить', danger: true }],
      },
    });
  });

  it('creates in a business without reading what is there', async () => {
    const { preview, send } = setup();
    expect(
      await preview({
        method: 'POST',
        path: '/brands/{brandId}/locations',
        params: { brandId: BRAND },
        body: { name: 'Восток' },
      }),
    ).toMatchObject({
      preview: {
        place: 'Локон',
        subject: null,
        changes: [{ label: 'name', value: 'Восток' }],
        quote: null,
      },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a closed operation',
      {
        method: 'DELETE' as const,
        path: '/brands/{brandId}',
        params: { brandId: BRAND },
      },
      'API_BLOCKED',
      'закрыта для ИИ',
    ],
    [
      'an unknown field: the API would drop it silently',
      { ...service, method: 'PATCH' as const, body: { cost: 45 } },
      'API_BAD_BODY',
      'body.cost: такого поля нет',
    ],
    [
      'a missing field',
      {
        method: 'POST' as const,
        path: '/brands/{brandId}/locations',
        params: { brandId: BRAND },
      },
      'API_BAD_BODY',
      'body.name: не указано',
    ],
    [
      'an unknown query parameter',
      { ...service, method: 'DELETE' as const, query: { force: true } },
      'API_BAD_BODY',
      'query.force: такого параметра нет',
    ],
    [
      'a file',
      {
        method: 'POST' as const,
        path: '/locations/{locationId}/product-import',
        params: { locationId: LOCATION },
      },
      'API_BAD_BODY',
      'принимает файл',
    ],
    [
      'more data than a person reads',
      {
        ...service,
        method: 'PATCH' as const,
        body: { note: 'x'.repeat(2_001) },
      },
      'API_CHANGE_TOO_BIG',
      'Слишком много данных',
    ],
  ])('does not offer %s', async (_, input, errorCode, text) => {
    expect(await setup().preview(input)).toMatchObject({
      refusal: {
        isError: true,
        errorCode,
        text: expect.stringContaining(text),
      },
    });
  });

  it('says that nothing would change', async () => {
    const result = await setup().preview({
      ...service,
      method: 'PATCH',
      body: { price: 40 },
    });
    expect(result).toEqual({
      refusal: { text: 'Менять нечего: там уже такие значения.' },
    });
  });

  const change = {
    ...service,
    method: 'PUT' as const,
    body: { price: 45 },
  };

  it('fills a PUT from the record as it is at the press', async () => {
    const { preview, run, send } = setup();
    const card = await preview(change);
    expect('pinned' in card && card.pinned).toBeTruthy();
    const pinned = 'pinned' in card ? card.pinned : {};
    expect((await run({ ...change, ...pinned })).isError).toBeUndefined();
    expect(send.mock.lastCall?.[0]).toMatchObject({
      method: 'PUT',
      body: { name: 'Стрижка', price: 45 },
    });
  });

  it('takes the press when the database put the fields in another order', async () => {
    const { preview, run, send } = setup();
    const edit = { ...service, method: 'PATCH' as const };
    const card = await preview({ ...edit, body: { price: 45, name: 'Уход' } });
    const pinned = 'pinned' in card ? card.pinned : {};
    const result = await run({
      ...edit,
      body: { name: 'Уход', price: 45 },
      ...pinned,
    });
    expect(result.isError).toBeUndefined();
    expect(send.mock.lastCall?.[0]).toMatchObject({
      method: 'PATCH',
      idempotencyKey: 'action-1',
    });
  });

  it('does nothing when the record is not the one of the card', async () => {
    const { run, send } = setup();
    expect(
      await run({ ...change, shown: ['Стрижка', 'price: 38 → 45'] }),
    ).toMatchObject({
      isError: true,
      errorCode: 'API_RECORD_CHANGED',
      forPerson: expect.stringContaining('изменилась'),
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  const archive = {
    method: 'POST' as const,
    path: '/locations/{locationId}/services/{serviceId}/archive',
    params: service.params,
  };

  it('names the record an action is done to', async () => {
    const { preview, send } = setup();
    const card = await preview(archive);
    expect(card).toMatchObject({
      preview: { subject: 'Стрижка', changes: [] },
    });
    expect(JSON.stringify(card)).not.toContain('не может показать');
    expect(send.mock.lastCall?.[0]).toMatchObject({
      method: 'GET',
      path: `/locations/${LOCATION}/services/${SERVICE}`,
    });
  });

  it('names the record though its address calls the id another way', async () => {
    const { preview, send } = setup();
    const card = await preview({
      method: 'PUT',
      path: '/locations/{locationId}/services/{id}/prices',
      params: { locationId: LOCATION, id: SERVICE },
    });
    expect(card).toMatchObject({ preview: { subject: 'Стрижка' } });
    expect(send.mock.lastCall?.[0]).toMatchObject({
      path: `/locations/${LOCATION}/services/${SERVICE}`,
    });
  });

  it('warns about an action to a record nobody can name', async () => {
    const { preview, send } = setup();
    send.mockResolvedValue({ status: 404 } as never);
    expect(JSON.stringify(await preview(archive))).toContain(
      'не может показать, что это за запись',
    );
  });

  it('does not take a value of a list for a record', async () => {
    const card = await setup().preview({
      method: 'DELETE',
      path: '/brands/{brandId}/policies/{role}',
      params: { brandId: BRAND, role: 'STAFF' },
    });
    expect(card).toMatchObject({
      preview: { lines: [expect.anything(), 'role: STAFF'] },
    });
  });

  it('warns when nobody can say what the record is', async () => {
    const { preview, send } = setup();
    send.mockResolvedValue({ status: 404 } as never);
    expect(await preview({ ...service, method: 'DELETE' })).toMatchObject({
      preview: {
        subject: null,
        lines: expect.arrayContaining([
          expect.stringContaining('не может показать, что это за запись'),
        ]),
      },
    });
  });
});
