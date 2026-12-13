import { ApiProperty } from '@nestjs/swagger';
import { MailingLevelDto } from './mailing-level.dto.js';

/** Which loyalty filters a one-off mailing offers. */
export class MailingFilterOptionsDto {
  @ApiProperty({ type: [MailingLevelDto], nullable: true, description: 'Null - the bonus program is off' })
  levels: MailingLevelDto[] | null;

  @ApiProperty({ type: Boolean, description: 'The brand has abonement templates' })
  abonements: boolean;
}
