-- Network of locations in the booking channels (docs/booking-network-api.md, docs/booking-network-tech.md section 1):
-- the scope of a page, the locations of network pages and widgets, branch selects in the channel totals, the address
-- of a location inside a network page and its coordinates.

-- AlterTable
ALTER TABLE "BookingPage" ADD COLUMN     "scope" "BookingPageScope" NOT NULL DEFAULT 'LOCATION';

-- AlterTable
ALTER TABLE "BookingPageStats" ADD COLUMN     "branchSelects" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "BookingWidgetStats" ADD COLUMN     "branchSelects" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Location" ADD COLUMN     "bookingSlug" VARCHAR(48),
ADD COLUMN     "geocodedQuery" VARCHAR(400),
ADD COLUMN     "latitude" DECIMAL(9,6),
ADD COLUMN     "longitude" DECIMAL(9,6);

-- Backfill "bookingSlug" as the application makes it (src/modules/location/rules/location-booking-slug.ts): the name in
-- Latin letters (src/shared/i18n/transliterate.ts; capital letters listed explicitly, since lower() leaves Cyrillic
-- as is under the C locale), anything else a hyphen, at most 44 characters, empty -> 'filial'; then the first free
-- of base, base-2 ... base-30 in the brand (deleted locations included) outside the reserved names, else base-<6 of
-- md5(id)>. Locations go by brand, creation time and id.
DO $$
DECLARE
  loc RECORD;
  base TEXT;
  candidate TEXT;
  suffix INT;
  reserved TEXT[] := ARRAY['opengraph-image', 'twitter-image', 'icon', 'apple-icon', 'sitemap', 'manifest'];
BEGIN
  FOR loc IN SELECT "id", "brandId", "name" FROM "Location" ORDER BY "brandId", "createdAt", "id" LOOP
    base := translate(
      replace(replace(replace(replace(replace(replace(replace(
      replace(replace(replace(replace(replace(replace(replace(btrim(loc."name"),
        'щ', 'sch'), 'Щ', 'sch'), 'ж', 'zh'), 'Ж', 'zh'), 'ц', 'ts'), 'Ц', 'ts'), 'ч', 'ch'),
        'Ч', 'ch'), 'ш', 'sh'), 'Ш', 'sh'), 'ю', 'yu'), 'Ю', 'yu'), 'я', 'ya'), 'Я', 'ya'),
      'абвгдеёзиійклмнопрстуўфхыэАБВГДЕЁЗИІЙКЛМНОПРСТУЎФХЫЭъьЪЬ',
      'abvgdeeziiyklmnoprstuufhyeabvgdeeziiyklmnoprstuufhye'
    );
    base := regexp_replace(lower(base), '[^a-z0-9]+', '-', 'g');
    base := btrim(left(base, 44), '-');
    IF base = '' THEN
      base := 'filial';
    END IF;

    candidate := NULL;
    FOR suffix IN 1..30 LOOP
      candidate := CASE WHEN suffix = 1 THEN base ELSE base || '-' || suffix END;
      EXIT WHEN NOT (candidate = ANY (reserved)) AND NOT EXISTS (
        SELECT 1 FROM "Location" l WHERE l."brandId" = loc."brandId" AND l."bookingSlug" = candidate
      );
      candidate := NULL;
    END LOOP;
    IF candidate IS NULL THEN
      candidate := btrim(left(base, 41), '-') || '-' || left(md5(loc."id"), 6);
    END IF;

    UPDATE "Location" SET "bookingSlug" = candidate WHERE "id" = loc."id";
  END LOOP;
END $$;

-- Direct inserts (e2e fixtures, seeds) get a random address; the application always writes a real one.
ALTER TABLE "Location" ALTER COLUMN "bookingSlug" SET DEFAULT ('f-'::text || substr(md5((random())::text), 1, 10)),
ALTER COLUMN "bookingSlug" SET NOT NULL;

-- CreateTable
CREATE TABLE "BookingPageLocation" (
    "pageId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "BookingPageLocation_pkey" PRIMARY KEY ("pageId","locationId")
);

-- CreateTable
CREATE TABLE "BookingWidgetLocation" (
    "widgetId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "BookingWidgetLocation_pkey" PRIMARY KEY ("widgetId","locationId")
);

-- CreateIndex
CREATE INDEX "BookingPageLocation_locationId_idx" ON "BookingPageLocation"("locationId");

-- CreateIndex
CREATE INDEX "BookingWidgetLocation_locationId_idx" ON "BookingWidgetLocation"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "Location_brandId_bookingSlug_key" ON "Location"("brandId", "bookingSlug");

-- AddForeignKey
ALTER TABLE "BookingPageLocation" ADD CONSTRAINT "BookingPageLocation_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "BookingPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingPageLocation" ADD CONSTRAINT "BookingPageLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingWidgetLocation" ADD CONSTRAINT "BookingWidgetLocation_widgetId_fkey" FOREIGN KEY ("widgetId") REFERENCES "BookingWidget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingWidgetLocation" ADD CONSTRAINT "BookingWidgetLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;
