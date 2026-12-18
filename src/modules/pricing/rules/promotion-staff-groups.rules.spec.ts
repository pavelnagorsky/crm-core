import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { LocationTerms } from '../../location/terms/interfaces/location-terms.interface.js';
import { PromotionStaffMember } from '../interfaces/promotion-staff-member.interface.js';
import { promotionStaffGroups } from './promotion-staff-groups.rules.js';

const forms = (plural: string) => ({ plural }) as LocationTerms['person'];
const terms: LocationTerms = { person: forms('мастера'), resource: forms('столы') };

const members: PromotionStaffMember[] = [
  { id: 'a', name: 'Анна', kind: StaffKind.PERSON },
  { id: 't', name: 'Пул 3', kind: StaffKind.RESOURCE },
  { id: 'o', name: 'Олег', kind: StaffKind.PERSON },
];

describe('promotionStaffGroups', () => {
  it('names people under the person word', () => {
    expect(promotionStaffGroups(['a', 'o'], members, terms)).toEqual([{ title: 'Мастера', names: ['Анна', 'Олег'] }]);
  });

  it('names resources under the resource word', () => {
    expect(promotionStaffGroups(['t'], members, terms)).toEqual([{ title: 'Столы', names: ['Пул 3'] }]);
  });

  it('puts people first when both kinds are chosen', () => {
    expect(promotionStaffGroups(['t', 'o'], members, terms)).toEqual([
      { title: 'Мастера', names: ['Олег'] },
      { title: 'Столы', names: ['Пул 3'] },
    ]);
  });

  it('leaves out unknown cards and gives nothing for an empty choice', () => {
    expect(promotionStaffGroups(['gone'], members, terms)).toEqual([]);
    expect(promotionStaffGroups([], members, terms)).toEqual([]);
  });
});
