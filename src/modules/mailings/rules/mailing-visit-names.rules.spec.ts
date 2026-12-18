import { StaffKind } from '@prisma/client';
import { VisitItemName } from '../../bookings/interfaces/visit-item-name.interface.js';
import { firstPersonItem } from './mailing-visit-names.rules.js';

const line = (staffId: string, staffKind: StaffKind): VisitItemName => ({
  serviceId: 's',
  serviceTitle: 'Услуга',
  staffId,
  staffName: staffId,
  staffKind,
});

describe('firstPersonItem', () => {
  it('skips a resource line before the person', () => {
    const items = [line('table', StaffKind.RESOURCE), line('anna', StaffKind.PERSON), line('oleg', StaffKind.PERSON)];
    expect(firstPersonItem(items)?.staffId).toBe('anna');
  });

  it('is empty for a visit only on resources', () => {
    expect(firstPersonItem([line('table', StaffKind.RESOURCE)])).toBeUndefined();
  });
});
