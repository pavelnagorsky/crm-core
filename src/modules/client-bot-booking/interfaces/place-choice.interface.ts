/** A location in «В какой филиал вас записать?». */
export interface PlaceChoice {
  do: 'place';
  locationId: string;
  /** What the person was after. */
  next: 'book' | 'contacts';
}
