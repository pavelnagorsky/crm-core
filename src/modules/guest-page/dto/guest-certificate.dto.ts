import { ApiProperty } from '@nestjs/swagger';
import { PublicLoyaltyCertificateDto } from '../../loyalty-public/dto/public-loyalty-certificate.dto.js';

export class GuestCertificateDto extends PublicLoyaltyCertificateDto {
  @ApiProperty({
    type: String,
    isArray: true,
    nullable: true,
    description: 'Where it works; null - in every location of the business',
  })
  locationIds: string[] | null;
}
