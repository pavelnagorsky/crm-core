import { ApiProperty } from '@nestjs/swagger';

/** One text for every reminder. */
export class SmsReminderTextDto {
  @ApiProperty({ type: String, description: 'With {variables}' })
  text: string;

  @ApiProperty({ type: Boolean })
  isDefault: boolean;
}
