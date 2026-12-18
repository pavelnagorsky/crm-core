import { Prisma, StaffKind } from '@prisma/client';
import { StaffScope } from '../enums/staff-scope.enum.js';

/** The staff `where` of a scope; one place for the «people only» filter of every module. */
export function staffScopeWhere(scope: StaffScope): Prisma.StaffWhereInput {
  switch (scope) {
    case StaffScope.PEOPLE:
      return { kind: StaffKind.PERSON };
    case StaffScope.RESOURCES:
      return { kind: StaffKind.RESOURCE };
    case StaffScope.PERFORMERS:
      return {};
  }
}

/** The scope of one kind: the list of people or the list of resources. */
export function scopeOfKind(kind: StaffKind): StaffScope {
  return kind === StaffKind.PERSON ? StaffScope.PEOPLE : StaffScope.RESOURCES;
}
