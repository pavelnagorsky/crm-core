import { FOUND_SERVICES } from '../constants/dialog-limits.constants.js';
import { SalonService } from '../interfaces/salon-service.interface.js';

/** Enough of a word to forgive its ending: «маникюра» finds «Маникюр». */
const STEM = 5;

/** The best matches first: words in the title count more than those in the description. */
export function findServices(
  services: readonly SalonService[],
  query: string,
): SalonService[] {
  const stems = wordsOf(query).map((word) => word.slice(0, STEM));
  if (!stems.length) return [];
  const scored = services.map((service) => {
    const title = plain(`${service.title} ${service.category ?? ''}`);
    const about = plain(service.description ?? '');
    const score = stems.reduce(
      (sum, stem) =>
        sum + (title.includes(stem) ? 3 : about.includes(stem) ? 1 : 0),
      0,
    );
    return { service, score };
  });
  return scored
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, FOUND_SERVICES)
    .map(({ service }) => service);
}

function wordsOf(text: string): string[] {
  return plain(text)
    .split(/[^a-zа-я0-9]+/)
    .filter((word) => word.length > 1);
}

function plain(text: string): string {
  return text.toLowerCase().replaceAll('ё', 'е');
}
