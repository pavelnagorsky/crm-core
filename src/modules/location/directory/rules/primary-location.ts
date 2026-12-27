import { DirectoryLocation } from '../interfaces/directory-location.interface.js';

/**
 * The location that stands for a business in lists, filters and analytics: its earliest living one. So a business with
 * locations in two cities is counted once.
 */
export function primaryLocation<
  T extends Pick<DirectoryLocation, 'id' | 'createdAt'>,
>(locations: readonly T[]): T | null {
  return locations.reduce<T | null>((first, next) => {
    if (!first) return next;
    const diff = next.createdAt.getTime() - first.createdAt.getTime();
    return diff < 0 || (diff === 0 && next.id < first.id) ? next : first;
  }, null);
}
