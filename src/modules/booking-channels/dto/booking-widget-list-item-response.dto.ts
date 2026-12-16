import { ApiProperty } from '@nestjs/swagger';
import { ChannelResponseContext } from '../interfaces/channel-response-context.interface.js';
import { BookingWidgetWithInitializationHistory } from '../interfaces/booking-widget-with-initialization-history.interface.js';
import { BookingWidgetInitializationResponseDto } from './booking-widget-initialization-response.dto.js';
import { BookingWidgetResponseDto } from './booking-widget-response.dto.js';

export class BookingWidgetListItemResponseDto extends BookingWidgetResponseDto {
  @ApiProperty({
    type: () => BookingWidgetInitializationResponseDto,
    isArray: true,
  })
  initializationHistory: BookingWidgetInitializationResponseDto[];

  static fromListEntity(
    widget: BookingWidgetWithInitializationHistory,
    context: ChannelResponseContext,
  ): BookingWidgetListItemResponseDto {
    const dto = Object.assign(
      new BookingWidgetListItemResponseDto(),
      BookingWidgetResponseDto.fromEntity(widget, context),
    );
    dto.initializationHistory = widget.initializationHistory.map(
      BookingWidgetInitializationResponseDto.fromEntity,
    );
    return dto;
  }
}
