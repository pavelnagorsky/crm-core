import { z } from 'zod';
import { AiToolSpec } from '../../ai-model/interfaces/ai-model.interface.js';
import { toolSpec } from '../../ai-model/rules/tool-spec.js';
import { CabinetPage } from '../../assistant-tools/enums/cabinet-page.enum.js';

export const NOT_HERE = 'not_here';

const WHAT_LENGTH = 80;

const inputOf = (pages: readonly CabinetPage[]) =>
  z.object({
    what: z
      .string()
      .trim()
      .min(1)
      .max(WHAT_LENGTH)
      .describe(
        'What cannot be done, a verb and its object, without a dot: «Изменить цену услуги», «Удалить клиента».',
      ),
    ...(pages.length && {
      page: z
        .enum(pages as [CabinetPage, ...CabinetPage[]])
        .optional()
        .describe(
          'The page of Klendo where it is done: the price, the time and the masters of a service are in services; discounts, promotions and prices by days in prices_and_promotions; shifts, days off and people of the team in staff_and_shifts; a phone or a name of a client in clients. The list has only the pages the person may open: leave it out only when none fits.',
        ),
    }),
    location_id: z
      .uuid()
      .optional()
      .describe('The location it is about, when there are several.'),
  });

const ALL_PAGES = Object.values(CabinetPage).length;

/** `pages`: what the person may open. */
export const notHereSpec = (pages: readonly CabinetPage[]): AiToolSpec =>
  toolSpec({
    name: NOT_HERE,
    description:
      'Finish the answer to a request to change something none of your tools changes. The server says so and gives a button to the page of Klendo. Not for a question you can answer.',
    input: inputOf(pages),
  });

/** Null: the model has to call it right. */
export function readNotHere(
  rawInput: unknown,
  pages: readonly CabinetPage[],
): { text: string; page?: CabinetPage; locationId?: string } | null {
  const parsed = inputOf(pages).safeParse(rawInput);
  if (!parsed.success) return null;
  const { what, location_id: locationId } = parsed.data;
  const page = parsed.data.page as CabinetPage | undefined;
  const said = `${what.charAt(0).toUpperCase()}${what.slice(1)}`.replace(
    /[\s.!?]+$/,
    '',
  );
  // Some pages are closed to the person: without a page it may be one of them.
  const mayBeClosed = !page && pages.length < ALL_PAGES;
  return {
    text: mayBeClosed
      ? `${said} здесь нельзя. Попросите владельца или администратора: это делают в Klendo.`
      : `${said} здесь нельзя, это делают в Klendo.`,
    page,
    locationId,
  };
}
