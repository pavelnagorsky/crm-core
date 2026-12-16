/** The path of a booking page without `/b/`: `lokon`, or `lokon-set/nemiga` for a location of a network page. */
export function bookingPagePath(slug: string, bookingSlug?: string | null): string {
  return bookingSlug ? `${slug}/${bookingSlug}` : slug;
}
