import { SetMetadata } from '@nestjs/common';
import { JOB_OUTBOX_KIND } from '../constants/job-outbox.constants.js';

/** Marks a provider implementing `JobOutboxKind`: the job-outbox service finds it at start. */
export const JobOutbox = (): ClassDecorator =>
  SetMetadata(JOB_OUTBOX_KIND, true);
