import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LocationFeature } from '@prisma/client';
import { Request } from 'express';
import { LocationService } from '../services/location.service.js';

export const LOCATION_FEATURE_KEY = 'location:feature';

/** 409 LOCATION_FEATURE_DISABLED when the location of the route works without the feature. */
@Injectable()
export class LocationFeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly locations: LocationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.getAllAndOverride<LocationFeature>(
      LOCATION_FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    );
    const { locationId } = context.switchToHttp().getRequest<Request>().params;
    await this.locations.assertFeature(String(locationId), feature);
    return true;
  }
}
