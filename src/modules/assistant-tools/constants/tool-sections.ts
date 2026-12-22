import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { AiSection } from '../enums/ai-section.enum.js';
import { ToolSection } from '../interfaces/tool-section.interface.js';

/**
 * The one table of what an AI agent reads, in the order of the consent screen. Tools take their permissions from it
 * (`sectionPermissions`), get_context lists what the person reads from it and the consent screen promises exactly that.
 * Clients are readable with `client` or by anyone who creates a manual booking: the booking dialog searches them.
 */
export const TOOL_SECTIONS: readonly ToolSection[] = [
  {
    section: AiSection.BOOKINGS,
    title: 'записи и календарь',
    tools: ['get_day', 'list_bookings', 'find_free_slots'],
    full: [Read(Claim.BOOKING)],
    own: [Read(Claim.BOOKING_OWN)],
  },
  {
    section: AiSection.CLIENTS,
    title: 'клиенты',
    tools: ['find_clients', 'get_client'],
    full: [Read(Claim.CLIENT), Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)],
  },
  {
    section: AiSection.ANALYTICS,
    title: 'отчёты',
    tools: ['get_report'],
    full: [Read(Claim.ANALYTICS_LOCATION)],
  },
  {
    section: AiSection.PAYROLL,
    title: 'зарплата',
    tools: ['get_payroll'],
    full: [Read(Claim.PAYROLL)],
    own: [Read(Claim.PAYROLL_OWN)],
  },
  {
    section: AiSection.INVENTORY,
    title: 'склад',
    tools: ['list_stock'],
    full: [Read(Claim.INVENTORY)],
  },
  {
    section: AiSection.REVIEWS,
    title: 'отзывы',
    tools: ['list_reviews'],
    full: [Read(Claim.REVIEW)],
  },
  {
    section: AiSection.SERVICES,
    title: 'услуги и цены',
    tools: ['list_services'],
    full: [Read(Claim.SERVICE)],
  },
  {
    section: AiSection.STAFF,
    title: 'сотрудники и смены',
    tools: ['list_staff'],
    full: [Read(Claim.STAFF)],
    own: [Read(Claim.STAFF_OWN)],
  },
];
