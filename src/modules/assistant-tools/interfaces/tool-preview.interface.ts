import { ToolResult } from './tool-result.interface.js';

/** An action as the person sees it before the press. Worded by the server from its own data, never by the model. */
export interface ToolPreview {
  titles: {
    /** «Записать?» */
    ask: string;
    /** «Записано» */
    done: string;
    /** «Запись не создана» */
    notDone: string;
  };
  subject: string | null;
  when: string | null;
  changes: { label: string; value: string }[];
  lines: string[];
  quote: string | null;
  /** Null: it belongs to the whole business. */
  place: string | null;
  /** What the client gets. */
  notice: string | null;
  /** Buttons that do it; `input` is what the button adds to the call. */
  confirm: {
    label: string;
    danger: boolean;
    input?: Record<string, unknown>;
  }[];
  /** «Не записывать» */
  drop: string;
  /** What else the person may ask instead: «Другое время». */
  other: string | null;
}

/**
 * `pinned`: what the person was shown and the press must not change silently, added to the input: the price, the
 * time, the staff, bookings inside a closed time. `refusal`: there is
 * nothing to offer, because it is not possible or, without `isError`, is done already.
 */
export type ToolPreviewResult =
  | { preview: ToolPreview; pinned?: Record<string, unknown> }
  | { refusal: ToolResult };
