import { ApiProperty } from '@nestjs/swagger';
import { OrderCaption } from '../../orders/captions/interfaces/order-caption.interface.js';

export class InventoryMovementOrderDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number, description: 'Number in the brand.' })
  number: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The visit of the order; null for a sale without a visit.',
  })
  bookingId: string | null;

  @ApiProperty({ type: String, nullable: true })
  clientName: string | null;

  @ApiProperty({ type: Boolean })
  voided: boolean;

  static fromEntity(entity: OrderCaption): InventoryMovementOrderDto {
    const dto = new InventoryMovementOrderDto();
    dto.id = entity.orderId;
    dto.number = entity.number;
    dto.bookingId = entity.bookingId;
    dto.clientName = entity.clientName;
    dto.voided = entity.voided;
    return dto;
  }
}
