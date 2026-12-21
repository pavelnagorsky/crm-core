import { ApiProperty } from '@nestjs/swagger';

export class AbonementTemplateImpactDto {
  @ApiProperty({
    type: Number,
    description:
      'ACTIVE abonements that keep what the save takes out of the template: it is no longer sold but stays with them.',
  })
  keptByAccounts: number;
}
