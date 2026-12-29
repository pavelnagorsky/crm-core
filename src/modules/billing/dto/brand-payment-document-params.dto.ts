import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { PaymentDocumentParamsDto } from './payment-document-params.dto.js';

export class BrandPaymentDocumentParamsDto extends PaymentDocumentParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  brandId: string;
}
