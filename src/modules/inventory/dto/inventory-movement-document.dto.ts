import { ApiProperty } from '@nestjs/swagger';
import { InventoryDocumentStatus } from '../enums/inventory-document-status.enum.js';
import { InventoryDocumentType } from '../enums/inventory-document-type.enum.js';
import { InventoryMovementDocument } from '../interfaces/inventory-movement-document.interface.js';

export class InventoryMovementDocumentDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number, description: 'Number in the brand.' })
  number: number;

  @ApiProperty({
    enum: InventoryDocumentType,
    enumName: 'InventoryDocumentType',
  })
  type: InventoryDocumentType;

  @ApiProperty({
    enum: InventoryDocumentStatus,
    enumName: 'InventoryDocumentStatus',
  })
  status: InventoryDocumentStatus;

  @ApiProperty({ type: String, nullable: true })
  reference: string | null;

  @ApiProperty({ type: String, nullable: true })
  supplierName: string | null;

  @ApiProperty({ type: String, nullable: true })
  reason: string | null;

  static fromEntity(
    entity: InventoryMovementDocument,
  ): InventoryMovementDocumentDto {
    const dto = new InventoryMovementDocumentDto();
    dto.id = entity.id;
    dto.number = entity.number;
    dto.type = entity.type;
    dto.status = entity.status;
    dto.reference = entity.reference;
    dto.supplierName = entity.supplierName;
    dto.reason = entity.reason;
    return dto;
  }
}
