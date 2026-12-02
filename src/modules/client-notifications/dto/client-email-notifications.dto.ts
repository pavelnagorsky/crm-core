import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { ClientEmailSettings } from '../interfaces/client-email-settings.interface.js';

/** Emails about staff changes; emails about the client's own actions always go. */
export class ClientEmailNotificationsDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  staffCreated: boolean;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  staffRescheduled: boolean;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  staffCancelled: boolean;

  static fromSettings(
    this: void,
    settings: ClientEmailSettings,
  ): ClientEmailNotificationsDto {
    return {
      staffCreated: settings.staffCreated,
      staffRescheduled: settings.staffRescheduled,
      staffCancelled: settings.staffCancelled,
    };
  }
}
