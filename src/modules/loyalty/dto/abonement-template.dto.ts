import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementTemplateView } from '../interfaces/abonement-template-view.interface.js';
import {
  activeLines,
  activeLineServices,
  templateVisits,
} from '../rules/abonement-template.rules.js';
import { AbonementTemplateLineDto } from './abonement-template-line.dto.js';
import { AbonementTemplateLocationDto } from './abonement-template-location.dto.js';
import { AbonementTemplateServiceDto } from './abonement-template-service.dto.js';

/** An abonement template with its active composition (removed rows are not shown). */
export class AbonementTemplateDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiPrice()
  price: string;

  @ApiProperty({
    type: String,
    description: 'Currency of the brand locations.',
  })
  currency: string;

  @ApiProperty({ enum: AbonementCounterMode, enumName: 'AbonementCounterMode' })
  counterMode: AbonementCounterMode;

  @ApiProperty({
    type: Number,
    description: 'PER_SERVICE: the sum of the lines.',
  })
  visits: number;

  @ApiProperty({ type: () => AbonementTemplateLineDto, isArray: true })
  lines: AbonementTemplateLineDto[];

  @ApiProperty({
    type: () => AbonementTemplateLocationDto,
    isArray: true,
    description:
      'Where it works: the locations of the composition services, with their levels.',
  })
  locations: AbonementTemplateLocationDto[];

  @ApiProperty({ type: Number })
  validityValue: number;

  @ApiProperty({ enum: ValidityUnit, enumName: 'ValidityUnit' })
  validityUnit: ValidityUnit;

  @ApiProperty({ enum: AbonementStartMode, enumName: 'AbonementStartMode' })
  startMode: AbonementStartMode;

  @ApiProperty({ type: Number, nullable: true })
  startWithinDays: number | null;

  @ApiProperty({ type: Number })
  freezeMaxTimes: number;

  @ApiProperty({ type: Number })
  freezeMaxDays: number;

  @ApiProperty({ type: Boolean })
  onSale: boolean;

  @ApiProperty({
    type: Number,
    description:
      'Sold abonements of all time, without the ones voided with their sale.',
  })
  soldCount: number;

  @ApiProperty({ type: Number })
  activeCount: number;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  static fromView(view: AbonementTemplateView): AbonementTemplateDto {
    const { template } = view;
    const dto = new AbonementTemplateDto();
    dto.id = template.id;
    dto.name = template.name;
    dto.price = MoneyUtils.format(template.price);
    dto.currency = view.currency;
    dto.counterMode = template.counterMode;
    dto.visits = templateVisits(template);
    dto.lines = activeLines(template).map((line) => {
      const item = new AbonementTemplateLineDto();
      item.id = line.id;
      item.title = line.title;
      item.visits = line.visits;
      item.visitPrice = MoneyUtils.format(view.visitPrices.get(line.id) ?? 0);
      item.services = activeLineServices(line).map(
        AbonementTemplateServiceDto.fromService,
      );
      return item;
    });
    dto.locations = view.locations.map((location) =>
      Object.assign(new AbonementTemplateLocationDto(), location),
    );
    dto.validityValue = template.validityValue;
    dto.validityUnit = template.validityUnit;
    dto.startMode = template.startMode;
    dto.startWithinDays = template.startWithinDays;
    dto.freezeMaxTimes = template.freezeMaxTimes;
    dto.freezeMaxDays = template.freezeMaxDays;
    dto.onSale = template.onSale;
    dto.soldCount = view.soldCount;
    dto.activeCount = view.activeCount;
    dto.createdAt = template.createdAt;
    dto.updatedAt = template.updatedAt;
    return dto;
  }
}
