/** A location chosen for a question; its texts are in the chat already. */
export interface AdminPlaceChoice {
  [key: string]: string;
  do: 'adminPlace';
  locationId: string;
}
