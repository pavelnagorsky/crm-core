import { ApiProperty } from '@nestjs/swagger';

export class AbonementTemplateImpactDto {
  @ApiProperty({
    type: Number,
    description:
      'ACTIVE abonements that keep what the save takes out of the template: «Новым не продаётся. У 12 проданных останется».',
  })
  keptByAccounts: number;
}
