import { ApiProperty } from '@nestjs/swagger';
import { AiAddonTermCalculator } from '../../billing/compute/ai-addon-term.calculator.js';
import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';

/** What is paid for. */
export class ClientAiTermDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'End of the last paid month, exclusive',
  })
  paidUntil: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Until then the rest of the last month works',
  })
  graceEndsAt: Date;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Dialogues a month of the pack that goes on or starts next; null: the term is over',
  })
  pack: number | null;

  static of(terms: AiAddonTerms, now = new Date()): ClientAiTermDto | null {
    const last = terms.months.at(-1);
    if (!last) return null;
    const [current] = AiAddonTermCalculator.remaining(terms, now);
    return Object.assign(new ClientAiTermDto(), {
      paidUntil: last.endsAt,
      graceEndsAt: AiAddonTermCalculator.graceEndsAt(terms)!,
      pack: current?.dialogs ?? null,
    });
  }
}
