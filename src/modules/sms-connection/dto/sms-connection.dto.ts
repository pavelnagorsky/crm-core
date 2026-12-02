import { ApiProperty } from '@nestjs/swagger';
import { SmsConnectionStatus, SmsProviderKind } from '@prisma/client';
import { SmsConnectionWithBalance } from '../interfaces/sms-connection-with-balance.interface.js';
import { SmsBalanceDto } from './sms-balance.dto.js';

/** The secret never leaves the server. */
export class SmsConnectionDto {
  @ApiProperty({ enum: SmsProviderKind, enumName: 'SmsProviderKind' })
  provider: SmsProviderKind;

  @ApiProperty({ type: String })
  login: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null: no sender name yet, nothing is sent',
  })
  sender: string | null;

  @ApiProperty({ enum: SmsConnectionStatus, enumName: 'SmsConnectionStatus' })
  status: SmsConnectionStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  checkedAt: string;

  @ApiProperty({
    type: () => SmsBalanceDto,
    nullable: true,
    description: 'Null: the service did not answer',
  })
  balance: SmsBalanceDto | null;

  static fromConnection(
    this: void,
    { connection, balance }: SmsConnectionWithBalance,
  ): SmsConnectionDto {
    return {
      provider: connection.provider,
      login: connection.login,
      sender: connection.sender,
      status: connection.status,
      checkedAt: connection.checkedAt.toISOString(),
      balance: balance && { sms: balance.sms, money: balance.money },
    };
  }
}
