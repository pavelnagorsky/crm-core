import { ApiProperty } from '@nestjs/swagger';

export class AbonementTemplateLevelDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: Boolean })
  isDefault: boolean;
}
