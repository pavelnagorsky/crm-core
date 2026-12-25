import { OpenAPIObject } from '@nestjs/swagger';
import { OpenApiDocumentStore } from '../../../../shared/openapi/openapi-document.store.js';
import { OpenApiOperationsService } from './openapi-operations.service.js';

const operation = (summary: string, schema?: string) => ({
  summary,
  responses: {},
  ...(schema && {
    requestBody: {
      content: {
        'application/json': {
          schema: { $ref: `#/components/schemas/${schema}` },
        },
      },
    },
  }),
});
const document = {
  openapi: '3.0.0',
  info: { title: 't', version: '1' },
  paths: {
    '/bookings': { get: operation('List bookings') },
    '/bookings/popular': { get: operation('Popular booking settings') },
    '/locations/{id}': { put: operation('Update a location', 'Location') },
  },
  components: {
    schemas: {
      Location: {
        properties: {
          name: { type: 'string' },
          isBookingConfirmationRequired: { type: 'boolean' },
          contacts: { $ref: '#/components/schemas/Contacts' },
        },
      },
      Contacts: { properties: { phone: { type: 'string' } } },
    },
  },
} as unknown as OpenAPIObject;

function setup() {
  const store = new OpenApiDocumentStore();
  store.set(document);
  return new OpenApiOperationsService(store);
}

describe('OpenApiOperationsService', () => {
  it('finds a setting by the name of its field and names the field', () => {
    const [first] = setup().search('booking confirmation', 10);
    expect(first).toMatchObject({
      method: 'PUT',
      template: '/locations/{id}',
      matchedFields: ['isBookingConfirmationRequired'],
    });
  });

  it('sees the fields of a nested object', () => {
    const found = setup().search('phone', 10);
    expect(found.map(({ template }) => template)).toEqual(['/locations/{id}']);
  });

  it('finds nothing without a known word', () => {
    expect(setup().search('payroll', 10)).toEqual([]);
    expect(setup().search('-', 10)).toEqual([]);
  });
});
