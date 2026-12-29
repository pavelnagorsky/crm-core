import { takeRest, withRest } from './rest-of-request.js';

describe('rest of a request', () => {
  it('is one more field of the action', () => {
    const spec = {
      name: 'cancel_booking',
      description: 'd',
      parameters: { type: 'object', properties: { booking_id: {} } },
    };
    const { properties } = withRest(spec).parameters as {
      properties: object;
    };
    expect(Object.keys(properties)).toEqual(['booking_id', 'rest_of_request']);
  });

  it('is taken out before the tool is called', () => {
    expect(
      takeRest({ booking_id: 'b', rest_of_request: ' отменить Ольгу ' }),
    ).toEqual({ input: { booking_id: 'b' }, rest: 'отменить Ольгу' });
  });

  it.each([
    { a: 1 },
    { a: 1, rest_of_request: ' ' },
    { a: 1, rest_of_request: 5 },
  ])('%j: nothing is left', (input) => {
    expect(takeRest(input)).toEqual({ input: { a: 1 }, rest: null });
  });

  it('keeps what fits', () => {
    expect(takeRest({ rest_of_request: 'я'.repeat(200) }).rest).toHaveLength(
      100,
    );
  });
});
