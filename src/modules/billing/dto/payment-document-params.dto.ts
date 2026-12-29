import { ApiProperty } from '@nestjs/swagger';
import { PaymentDocumentKind } from '@prisma/client';
import { IsEnum, IsUUID } from 'class-validator';

export class PaymentDocumentParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;

  @ApiProperty({ enum: PaymentDocumentKind, enumName: 'PaymentDocumentKind' })
  @IsEnum(PaymentDocumentKind)
  kind: PaymentDocumentKind;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  subjectId: string;
}
