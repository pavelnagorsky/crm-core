-- Business types of the registry (docs/location-features-api.md) and the location features. The values go in their
-- own migration: a value added in a transaction cannot be used in it.

-- AlterEnum
ALTER TYPE "BusinessType" ADD VALUE 'DANCE_STUDIO';
ALTER TYPE "BusinessType" ADD VALUE 'BILLIARDS';
ALTER TYPE "BusinessType" ADD VALUE 'KARAOKE';
ALTER TYPE "BusinessType" ADD VALUE 'SAUNA';
ALTER TYPE "BusinessType" ADD VALUE 'SPORTS_COURTS';
ALTER TYPE "BusinessType" ADD VALUE 'GAMING_CLUB';
ALTER TYPE "BusinessType" ADD VALUE 'CAR_WASH';

-- CreateEnum
CREATE TYPE "LocationFeature" AS ENUM ('PEOPLE', 'RESOURCES', 'GROUPS');
