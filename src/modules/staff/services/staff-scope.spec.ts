import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { StaffService } from './staff.service.js';

const SOURCE = readFileSync(
  new URL('./staff.service.ts', import.meta.url),
  'utf8',
);

/**
 * Every public method of StaffService belongs to one group of docs/resources-rental-tech.md (3.2): a new method
 * fails here until someone decides whether it reads people, resources or both.
 */
const GROUPS = {
  /** About people only: StaffScope.PEOPLE inside, no parameter. */
  people: [
    'resolveForProductSale',
    'matchActiveByNames',
    'endingSchedules',
    'listScheduleFlags',
    'namesInLocations',
  ],
  /** Plan seats: any kind with at least one service. */
  seats: ['countActiveSeats', 'countActiveSeatsByBrands'],
  /** By userId: a resource never has one (database CHECK). */
  byUser: [
    'accessProfilesForUser',
    'findActiveProfile',
    'resolveOwnProfile',
    'resolveInvitationProfile',
    'bindAccessProfile',
    'releaseAccessProfile',
    'findLinkedUserIds',
    'createInitialOwner',
  ],
  /** Mixed readers: the scope or the kind filter is required. */
  scoped: [
    'listInLocation',
    'idsInLocation',
    'search',
    'exportPage',
    'getStatusCounts',
    'countByPriceLevel',
    'setupFacts',
  ],
  /** By id: the kind is in the answer, the caller decides. */
  byId: [
    'findById',
    'findWithServiceCount',
    'findWithServiceCountInLocation',
    'namesByIds',
    'listActiveAssignments',
  ],
  /** Writes by id: the kind is checked on the row. */
  writes: [
    'create',
    'update',
    'changeStatus',
    'delete',
    'setServiceSetup',
    'assignAllResources',
    'listServicePriceRows',
    'listPersonalPriceRows',
    'readServicePrices',
    'setServicePrices',
    'setPricesForService',
    'resetPriceLevel',
    'getShifts',
    'replaceShifts',
    'replaceStaffShifts',
  ],
  /** Own shifts of any performer; the work by kind and location hours is StaffScheduleService. */
  shifts: ['locationIdsWithShiftsFrom'],
  /** About resources only: StaffScope.RESOURCES inside. */
  resources: ['locationIdsWithBookableResources'],
  /** Booking engine: every performer. */
  performers: [
    'listActiveWithServices',
    'listOnlineWithServices',
    'resolveStaffForService',
    'resolveStaffingForServices',
    'servicesPerformableBy',
    'listPricingProfiles',
  ],
} as const;

function publicMethods(): string[] {
  return Object.getOwnPropertyNames(StaffService.prototype).filter(
    (name) =>
      name !== 'constructor' &&
      typeof Object.getOwnPropertyDescriptor(StaffService.prototype, name)
        ?.value === 'function',
  );
}

describe('StaffService scope groups', () => {
  const grouped = Object.values(GROUPS).flat();

  it('puts every public method in exactly one group', () => {
    const privateNames = new Set(
      [...SOURCE.matchAll(/^  private (?:async )?(\w+)\(/gm)].map(
        (match) => match[1],
      ),
    );
    const unknown = publicMethods().filter(
      (name) => !grouped.includes(name as never) && !privateNames.has(name),
    );
    expect(unknown).toEqual([]);
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it('lists only methods that exist', () => {
    const methods = new Set(publicMethods());
    expect(grouped.filter((name) => !methods.has(name))).toEqual([]);
  });

  it('filters people in every method of the people group', () => {
    const missing = GROUPS.people.filter(
      (name) =>
        !String(
          Object.getOwnPropertyDescriptor(StaffService.prototype, name)?.value,
        ).includes('PEOPLE'),
    );
    expect(missing).toEqual([]);
  });
});
