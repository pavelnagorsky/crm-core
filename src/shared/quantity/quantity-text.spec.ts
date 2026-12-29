import { Prisma } from '@prisma/client';
import { quantityText } from './quantity-text.js';

it('writes a quantity without the raw float', () => {
  expect(quantityText('1.500')).toBe('1,5');
  expect(quantityText(new Prisma.Decimal('0.250'))).toBe('0,25');
  expect(quantityText(0.1 + 0.2)).toBe('0,3');
});
