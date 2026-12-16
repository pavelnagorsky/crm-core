-- The map widget link of a location gives way to coordinates (docs/booking-network-tech.md section 1). No production
-- yet: on stage old replicas may fail reads of a location for up to 180 s while the release rolls out.

-- AlterTable
ALTER TABLE "Location" DROP COLUMN "map_widget_url";
