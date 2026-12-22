import { Claim } from '../../../access/enums/claim.enum.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { ContextSection } from './interfaces/context-section.interface.js';

/** What get_context lists as readable, with the permissions of the cabinet screens behind each tool. */
export const CONTEXT_SECTIONS: readonly ContextSection[] = [
  {
    title: 'записи и календарь',
    tools: ['get_day', 'list_bookings', 'find_free_slots'],
    full: [Read(Claim.BOOKING)],
    own: [Read(Claim.BOOKING_OWN)],
  },
  {
    title: 'услуги и цены',
    tools: ['list_services'],
    full: [Read(Claim.SERVICE)],
  },
  {
    title: 'сотрудники и смены',
    tools: ['list_staff'],
    full: [Read(Claim.STAFF)],
    own: [Read(Claim.STAFF_OWN)],
  },
  {
    title: 'отчёты',
    tools: ['get_report'],
    full: [[Read(Claim.ANALYTICS_LOCATION), Read(Claim.ANALYTICS_BRAND)]],
  },
  {
    title: 'клиенты',
    tools: ['find_clients', 'get_client'],
    full: [
      [Read(Claim.CLIENT), Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)],
    ],
  },
  {
    title: 'зарплата',
    tools: ['get_payroll'],
    full: [Read(Claim.PAYROLL)],
    own: [Read(Claim.PAYROLL_OWN)],
  },
  {
    title: 'склад',
    tools: ['list_stock'],
    full: [Read(Claim.INVENTORY)],
  },
  {
    title: 'отзывы',
    tools: ['list_reviews'],
    full: [Read(Claim.REVIEW)],
  },
];
