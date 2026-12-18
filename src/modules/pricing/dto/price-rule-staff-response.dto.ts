import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { PriceRuleStaffView } from '../interfaces/price-rule-staff-view.interface.js';

export class PriceRuleStaffResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Current name; null when the staff member is gone.',
  })
  name: string | null;

  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    nullable: true,
    description: 'Person or resource; null when the staff member is gone.',
  })
  kind: StaffKind | null;

  static fromView(staff: PriceRuleStaffView): PriceRuleStaffResponseDto {
    const dto = new PriceRuleStaffResponseDto();
    dto.id = staff.id;
    dto.name = staff.name;
    dto.kind = staff.kind;
    return dto;
  }
}
