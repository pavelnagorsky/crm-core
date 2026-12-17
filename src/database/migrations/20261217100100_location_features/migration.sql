-- Features of a location (docs/location-features-api.md). Existing locations get the preset of their business type:
-- studios with classes also get group classes, the photo studio also rents places.

-- AlterTable
ALTER TABLE "Location" ADD COLUMN "features" "LocationFeature"[] NOT NULL DEFAULT ARRAY['PEOPLE']::"LocationFeature"[];

UPDATE "Location" SET "features" = ARRAY['PEOPLE', 'GROUPS']::"LocationFeature"[]
WHERE "businessType" IN ('FITNESS', 'YOGA_STUDIO', 'EDUCATION');

UPDATE "Location" SET "features" = ARRAY['PEOPLE', 'RESOURCES']::"LocationFeature"[]
WHERE "businessType" = 'PHOTO_STUDIO';

-- PEOPLE or RESOURCES is on, GROUPS needs PEOPLE (validateFeatures checks the same before writing).
ALTER TABLE "Location" ADD CONSTRAINT "Location_features_check" CHECK (
  ("features" && ARRAY['PEOPLE', 'RESOURCES']::"LocationFeature"[])
  AND (NOT ("features" @> ARRAY['GROUPS']::"LocationFeature"[]) OR "features" @> ARRAY['PEOPLE']::"LocationFeature"[])
);
