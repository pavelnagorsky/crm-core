import { Module } from '@nestjs/common';
import { OrderCaptionsService } from './services/order-captions.service.js';

/**
 * Captions of orders for lists of other modules, read-only. It needs only the database, so
 * the stock module can import it without importing orders (orders import stock).
 */
@Module({
  providers: [OrderCaptionsService],
  exports: [OrderCaptionsService],
})
export class OrderCaptionsModule {}
