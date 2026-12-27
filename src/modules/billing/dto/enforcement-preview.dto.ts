import { ApiProperty } from '@nestjs/swagger';
import { EnforcementPreview } from '../interfaces/enforcement-preview.interface.js';

export class EnforcementPreviewDto {
  @ApiProperty({ description: 'Businesses whose cabinet and booking close' })
  accessClosed: number;

  @ApiProperty({
    description:
      'Businesses that keep the access but have more staff or locations than their plan allows',
  })
  overLimit: number;

  static of({
    accessClosed,
    overLimit,
  }: EnforcementPreview): EnforcementPreviewDto {
    return Object.assign(new EnforcementPreviewDto(), {
      accessClosed,
      overLimit,
    });
  }
}
