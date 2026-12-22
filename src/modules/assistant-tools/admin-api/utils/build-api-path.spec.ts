import { ParameterObject } from '@nestjs/swagger';
import { buildApiPath } from './build-api-path.js';

const UUID = '0b9c0f9e-1111-4111-8111-111111111111';
const declared: ParameterObject[] = [
  {
    name: 'brandId',
    in: 'path',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  },
  {
    name: 'role',
    in: 'path',
    required: true,
    schema: { type: 'string', enum: ['MANAGER', 'STAFF'] },
  },
];

describe('buildApiPath', () => {
  it('fills checked params into the template', () => {
    expect(
      buildApiPath(
        '/brands/{brandId}/access/policies/{role}',
        { brandId: UUID, role: 'STAFF' },
        declared,
      ),
    ).toEqual({ path: `/brands/${UUID}/access/policies/STAFF` });
  });

  it.each([
    '..',
    '../auth',
    'a/b',
    'a\\b',
    '%2f',
    '%2e%2e',
    'x?y=1',
    'x#y',
    'admin@evil.com',
    'line\nbreak',
    '\u0000',
    '',
    'x'.repeat(201),
  ])('refuses the param %j', (value) => {
    expect(buildApiPath('/things/{id}', { id: value }, [])).toHaveProperty(
      'error',
    );
  });

  it('checks the schema format', () => {
    expect(
      buildApiPath('/brands/{brandId}', { brandId: 'not-a-uuid' }, declared),
    ).toEqual({
      error: 'Параметры пути: brandId: нужен uuid',
    });
    expect(
      buildApiPath(
        '/brands/{brandId}/access/policies/{role}',
        { brandId: UUID, role: 'OWNER' },
        declared,
      ),
    ).toHaveProperty('error');
  });

  it('refuses missing and unknown params', () => {
    expect(buildApiPath('/brands/{brandId}', {}, declared)).toHaveProperty(
      'error',
    );
    expect(
      buildApiPath(
        '/brands/{brandId}',
        { brandId: UUID, extra: '1' },
        declared,
      ),
    ).toHaveProperty('error');
  });
});
