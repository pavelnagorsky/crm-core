/** A location where the abonement works, with the master levels it covers there. */
export interface AbonementTemplateLocationView {
  id: string;
  name: string;
  levels: { id: string; name: string; isDefault: boolean }[];
}
