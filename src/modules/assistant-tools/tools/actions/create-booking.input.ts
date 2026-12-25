import { z } from 'zod';
import { MULTI_SERVICE_MAX_ITEMS } from '../../../services/constants/multi-service.constants.js';
import { canonicalPhone } from '../../../../shared/phone/canonical-phone.js';
import regularExpressions from '../../../../shared/regular-expressions.js';
import { locationIdInput, startAtInput } from '../../inputs/common.inputs.js';

/** The input of create_booking: a visit from a find_free_slots line or a group class, and the client. */
export const createBookingInput = z
  .object({
    location_id: locationIdInput,
    service_ids: z
      .array(z.uuid())
      .min(1)
      .max(MULTI_SERVICE_MAX_ITEMS)
      .optional()
      .describe(
        'Services of one visit in the order they go, exactly as passed to find_free_slots. Not for a group class.',
      ),
    start_at: startAtInput.optional(),
    staff_ids: z
      .array(z.uuid())
      .min(1)
      .max(MULTI_SERVICE_MAX_ITEMS)
      .optional()
      .describe(
        'staff_id (or staff_ids, in the service order) from the find_free_slots line. Nobody else takes the visit: if they are busy now, nothing is created.',
      ),
    expected_total: z
      .string()
      .regex(regularExpressions.moneyAmount, 'Сумма в формате 45.00')
      .optional()
      .describe(
        'total from the find_free_slots line, as is. A higher price now creates nothing and the answer gives the new one.',
      ),
    group_session_id: z
      .uuid()
      .optional()
      .describe(
        'A group class: group_session_id from find_free_slots. Then no service_ids; start_at and staff_ids only to be sure that the class was not moved.',
      ),
    client_id: z
      .uuid()
      .optional()
      .describe(
        'An existing client: client_id from find_clients or get_client. Preferred: search first.',
      ),
    first_name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe('A new client: first name. Needs phone.'),
    last_name: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe('A new client: last name.'),
    phone: z
      .string()
      .max(30)
      .refine(
        (value) =>
          regularExpressions.phone.test(canonicalPhone(value) || value),
        'Телефон с кодом страны, например +375291234567',
      )
      .optional()
      .describe(
        'A new client: phone with the country code, +375291234567. A client with this phone already in the brand gets the booking.',
      ),
    note: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .describe('A note for staff, the client does not see it.'),
    notify_client: z
      .boolean()
      .default(true)
      .describe(
        'Tell the client of the new booking by email and SMS as the location sends them. Default true. false silences only this message: reminders and later changes still go to the client.',
      ),
  })
  .superRefine((value, ctx) => {
    const group = value.group_session_id !== undefined;
    if (group && value.service_ids)
      ctx.addIssue({
        code: 'custom',
        path: ['service_ids'],
        message: 'Для занятия не передаётся: только group_session_id',
      });
    for (const [key, field] of Object.entries({
      service_ids: value.service_ids,
      start_at: value.start_at,
      staff_ids: value.staff_ids,
      expected_total: value.expected_total,
    })) {
      if (!group && field === undefined)
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Обязательно: возьмите из строки find_free_slots',
        });
    }
    if (
      !group &&
      value.service_ids &&
      value.staff_ids &&
      value.staff_ids.length !== value.service_ids.length
    )
      ctx.addIssue({
        code: 'custom',
        path: ['staff_ids'],
        message: 'По одному сотруднику на каждую услугу, в том же порядке',
      });
    if (!value.client_id && !(value.first_name && value.phone))
      ctx.addIssue({
        code: 'custom',
        path: ['client_id'],
        message:
          'Нужен клиент: client_id из find_clients или имя и телефон нового',
      });
  });

export type CreateBookingInput = z.infer<typeof createBookingInput>;
