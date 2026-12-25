import { SchemaObject } from '@nestjs/swagger';
import { bodyMistakes } from './body-mistakes.js';

const schema = {
  type: 'object',
  required: ['name', 'mode'],
  properties: {
    name: { type: 'string' },
    mode: { type: 'string', enum: ['A', 'B'], default: 'A' },
    count: { type: 'integer', nullable: true },
    days: {
      type: 'array',
      items: {
        type: 'object',
        required: ['day'],
        properties: { day: { type: 'string' }, isOpen: { type: 'boolean' } },
      },
    },
    settings: {
      nullable: true,
      allOf: [{ type: 'object', properties: { color: { type: 'string' } } }],
    },
    any: { oneOf: [{ type: 'string' }, { type: 'number' }] },
    extra: { type: 'object', additionalProperties: true },
  },
} as unknown as SchemaObject;

describe('bodyMistakes', () => {
  it('passes a right body', () => {
    expect(
      bodyMistakes(
        schema,
        {
          name: 'x',
          count: null,
          days: [{ day: 'MONDAY', isOpen: true }],
          settings: { color: 'red' },
          any: 5,
          extra: { whatever: 1 },
        },
        'body',
      ),
    ).toEqual([]);
  });

  it('names every wrong place', () => {
    expect(
      bodyMistakes(
        schema,
        {
          mode: 'C',
          count: '5',
          days: [{ isOpen: 'да' }],
          settings: { colour: 'red' },
          nmae: 'x',
        },
        'body',
      ),
    ).toEqual([
      'body.name: не указано',
      'body.mode: одно из A, B',
      'body.count: нужно целое число',
      'body.days[0].day: не указано',
      'body.days[0].isOpen: нужно true или false',
      'body.settings.colour: такого поля нет',
      'body.nmae: такого поля нет',
    ]);
    expect(bodyMistakes(schema, [], 'body')).toEqual(['body: нужен объект']);
    expect(bodyMistakes(schema, { name: 'x', days: {} }, 'body')).toEqual([
      'body.days: нужен список',
    ]);
  });
});
