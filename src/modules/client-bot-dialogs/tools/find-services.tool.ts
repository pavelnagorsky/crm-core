import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { findServices } from '../rules/find-services.js';
import { serviceLine } from '../rules/salon-data.js';

const input = z.object({
  query: z
    .string()
    .min(1)
    .describe('Words of the title or of the description, in Russian.'),
});

@Injectable()
export class FindServicesTool implements ClientTool<typeof input> {
  readonly name = 'find_services';
  readonly description =
    'Services by words, with descriptions and masters. For a question about what a service is, and for services that are not in the list.';
  readonly input = input;

  run(
    { query }: z.output<typeof input>,
    { facts }: DialogContext,
  ): Promise<ClientToolAnswer> {
    const found = findServices(facts.services, query);
    return Promise.resolve({
      forModel: found.length
        ? JSON.stringify(
            found.map((service) => ({
              ...serviceLine(service),
              description: service.description,
              masters: facts.masters
                .filter(({ serviceIds }) => serviceIds.has(service.id))
                .map(({ ref, name, about }) => ({ ref, name, about })),
            })),
          )
        : 'Такой услуги нет. Скажите об этом или предложите похожую из списка.',
    });
  }
}
