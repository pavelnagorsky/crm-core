import { SchemaObject } from '@nestjs/swagger';
import { keepUnsent } from './keep-unsent.js';

const schema = {
  type: 'object',
  required: ['name', 'phone', 'code'],
  properties: {
    code: { type: 'string' },
    name: { type: 'string' },
    phone: { type: 'string' },
    note: { type: 'string' },
    fileIds: { type: 'array', items: { type: 'string' } },
    files: { type: 'array', items: { type: 'string' } },
  },
} as unknown as SchemaObject;

it('keeps what the model did not send and tells what it could not keep', () => {
  expect(
    keepUnsent(
      schema,
      { name: 'Новое' },
      {
        id: '1',
        name: 'Старое',
        phone: '+375291234567',
        note: null,
        files: [{ id: 'f' }],
      },
    ),
  ).toEqual({
    body: { name: 'Новое', phone: '+375291234567' },
    atRisk: ['files'],
    unseen: ['fileIds'],
  });
});

it('fills only what is required where the route keeps the rest itself', () => {
  const current = { phone: '1', note: 'x', files: [{}] };
  expect(keepUnsent(schema, {}, current, 'all')).toEqual({
    body: { phone: '1' },
    atRisk: [],
    unseen: [],
  });
  expect(keepUnsent(schema, {}, current, ['note', 'files'])).toEqual({
    body: { phone: '1' },
    atRisk: [],
    unseen: ['fileIds'],
  });
});
