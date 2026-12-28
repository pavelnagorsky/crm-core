/** The location on a map; null while its coordinates are unknown. */
export function mapUrl(
  point: { latitude: unknown; longitude: unknown } | null,
): string | null {
  if (!point || point.latitude === null || point.longitude === null)
    return null;
  return `https://yandex.ru/maps/?pt=${Number(point.longitude)},${Number(point.latitude)}&z=16&l=map`;
}
