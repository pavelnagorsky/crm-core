/** A location where the abonement works now: its master levels and services with their counter. */
export interface AbonementLocationView {
  id: string;
  name: string;
  levels: { id: string; name: string }[];
  services: { id: string; title: string; counterId: string }[];
}
