/** What a button does, docs/client-bot-api.md. */
export type ClientPress =
  | { do: 'book' | 'bookings' | 'contacts' | 'admin' }
  | { do: 'locations' }
  | { do: 'choice'; id: string; index: number }
  | {
      do:
        | 'confirm'
        | 'otherTime'
        | 'noAbonement'
        | 'otherPerson'
        | 'rename'
        | 'backToVisit';
      id: string;
    }
  | { do: 'open' | 'move' | 'cancel' | 'cancelYes' | 'keep'; id: string }
  | { do: 'askMove' | 'askCancel' | 'late'; id: string }
  | { do: 'showAdmin'; id: string }
  | { do: 'forget' | 'forgetYes' | 'forgetNo' };
