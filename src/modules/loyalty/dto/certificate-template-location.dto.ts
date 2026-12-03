import { ApiProperty } from '@nestjs/swagger';

export class CertificateTemplateLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}
