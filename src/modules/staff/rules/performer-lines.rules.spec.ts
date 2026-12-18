import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { linesOfKind, performerNames } from './performer-lines.rules.js';

const line = (staffName: string, staffKind: StaffKind) => ({
  staffName,
  staffKind,
});

describe('performer lines', () => {
  const lines = [
    line('Пул 3', StaffKind.RESOURCE),
    line('Анна', StaffKind.PERSON),
    line(' Анна ', StaffKind.PERSON),
    line('Ольга', StaffKind.PERSON),
    line('', StaffKind.PERSON),
  ];

  it('takes the lines of one kind in order', () => {
    expect(
      linesOfKind(lines, StaffKind.PERSON).map((item) => item.staffName),
    ).toEqual(['Анна', ' Анна ', 'Ольга', '']);
    expect(
      linesOfKind([line('Пул 3', StaffKind.RESOURCE)], StaffKind.PERSON),
    ).toEqual([]);
  });

  it('names each performer of the kind once', () => {
    expect(performerNames(lines, StaffKind.PERSON)).toEqual(['Анна', 'Ольга']);
    expect(performerNames(lines, StaffKind.RESOURCE)).toEqual(['Пул 3']);
  });
});
