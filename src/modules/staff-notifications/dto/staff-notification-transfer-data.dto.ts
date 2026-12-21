import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** TRANSFER_RECEIVED, TRANSFER_CANCELLED: a transfer from another location came or was voided. */
export class StaffNotificationTransferDataDto {
  @ApiProperty({
    enum: [
      StaffNotificationKind.TRANSFER_RECEIVED,
      StaffNotificationKind.TRANSFER_CANCELLED,
    ],
  })
  kind:
    | typeof StaffNotificationKind.TRANSFER_RECEIVED
    | typeof StaffNotificationKind.TRANSFER_CANCELLED;

  @ApiProperty({ type: String, format: 'uuid' })
  documentId: string;

  @ApiProperty({ type: String, example: 'Center' })
  sourceLocationName: string;

  @ApiProperty({
    type: Number,
    example: 5,
    description: 'Products of the document',
  })
  productCount: number;
}
