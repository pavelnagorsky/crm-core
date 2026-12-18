import { ApiProperty } from '@nestjs/swagger';
import { ResourceTerm } from '@prisma/client';
import { TermFormsDto } from './term-forms.dto.js';

/** A word for resources the location form offers. */
export class ResourceTermOptionDto {
  @ApiProperty({ enum: ResourceTerm, enumName: 'ResourceTerm' })
  code: ResourceTerm;

  @ApiProperty({ type: () => TermFormsDto })
  forms: TermFormsDto;
}
