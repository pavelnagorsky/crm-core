import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { ClientTool } from '../interfaces/client-tool.interface.js';

const MAX_CHOICES = 6;
const CHOICE_LENGTH = 40;

const input = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .describe('The whole message above the buttons, with the question.'),
  choices: z
    .array(z.string().trim().min(1))
    .min(2)
    .describe(
      `Up to ${MAX_CHOICES} buttons, each up to ${CHOICE_LENGTH} characters: a press says these words for the client.`,
    ),
});

@Injectable()
export class OfferChoicesTool implements ClientTool<typeof input> {
  readonly name = 'offer_choices';
  readonly description =
    'Asks the client to choose one of a few variants by a button: which service, which master. Never for free times. Ends the answer.';
  readonly input = input;

  run({ text, choices }: z.output<typeof input>): Promise<ClientToolAnswer> {
    const isFine =
      choices.length <= MAX_CHOICES &&
      new Set(choices).size === choices.length &&
      choices.every((choice) => choice.length <= CHOICE_LENGTH);
    return Promise.resolve(
      isFine
        ? { text, choices }
        : {
            forModel: `Кнопок не больше ${MAX_CHOICES}, они должны отличаться и быть не длиннее ${CHOICE_LENGTH} символов.`,
          },
    );
  }
}
