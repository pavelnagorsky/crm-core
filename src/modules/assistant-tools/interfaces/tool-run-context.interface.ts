import { Location } from '@prisma/client';
import { ToolContext } from './tool-context.interface.js';

/** What `run` gets: the context plus the location of this call, read once (time zone, currency). */
export interface ToolRunContext extends ToolContext {
  /**
   * The location named by `location_id`, or the only location of the connection. Absent when the input names none
   * and the connection has several: a tool that works with one location asks for it.
   */
  location?: Location;
}
