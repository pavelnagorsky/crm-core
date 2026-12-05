import { ApiProperty } from '@nestjs/swagger';
import { ServiceStatus } from '../../services/enums/service-status.enum.js';

/** A service in an abonement template or a «Подберём по названию» match. */
export class AbonementTemplateServiceDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ enum: ServiceStatus, enumName: 'ServiceStatus' })
  status: ServiceStatus;

  static fromService(service: {
    id: string;
    title: string;
    locationId: string;
    status: ServiceStatus;
  }): AbonementTemplateServiceDto {
    const dto = new AbonementTemplateServiceDto();
    dto.id = service.id;
    dto.title = service.title;
    dto.locationId = service.locationId;
    dto.status = service.status;
    return dto;
  }
}
