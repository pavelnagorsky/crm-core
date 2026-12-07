import { CalendarEvent } from '@prisma/client';
import { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

export const CALENDAR_AUDIT_FIELDS: FieldDescriptor<CalendarEvent>[] = [
  { key: 'startDateTime', type: 'walltime' },
  { key: 'endDateTime', type: 'walltime' },
  { key: 'repeatUntil', type: 'date' },
  { key: 'repeatType', i18n: 'calendarRepeatType' },
];
