import { ToolRecord } from './tool-record.interface.js';

/** A tool answer: Russian text for the model, plus what the call log keeps. */
export interface ToolResult {
  text: string;
  isError?: boolean;
  /** A refusal in words for the person who pressed the button; without it they hear only that it did not work. */
  forPerson?: string;
  /** Error code for the call log: an `ErrorCode` or a tool's own short code. */
  errorCode?: string;
  /** What came of an action (what the client gets, what the API answered), for the person who pressed the button. */
  notice?: string;
  /** Bookings and clients named in the text; only the dialogue looks at them. */
  records?: ToolRecord[];
  /** Id of the record the call created or changed. */
  targetId?: string;
  /** Up to 500 characters for the call log (api_call: method, path template, params). */
  details?: string;
}
