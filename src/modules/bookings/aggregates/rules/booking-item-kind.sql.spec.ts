import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { bookingItemKindSql } from './booking-item-kind.sql.js';

describe('bookingItemKindSql', () => {
  it('compares the line kind as the enum', () => {
    const sql = bookingItemKindSql('bi', StaffKind.PERSON);
    expect(sql.sql).toBe('bi."staffKind" = ?::"StaffKind"');
    expect(sql.values).toEqual(['PERSON']);
  });
});
