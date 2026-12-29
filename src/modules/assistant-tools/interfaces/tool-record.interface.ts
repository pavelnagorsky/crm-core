/** What a tool showed the model by name: the dialogue gives those that the answer names as buttons. */
export type ToolRecord =
  | {
      kind: 'client';
      id: string;
      name: string;
      /** «12 ноября»: tells namesakes apart. */
      lastVisit?: string;
    }
  | {
      kind: 'booking';
      id: string;
      /** Null: a visit without a client card. */
      clientId: string | null;
      name: string;
      /** «25 декабря», as in the lines of the tools. */
      day: string;
      /** «14:00» */
      time: string;
    };
