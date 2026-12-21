-- Overlap reads of a location (calendar, load, block conflicts) bound only the start from above: by
-- (locationId, startAt) they scanned every past item of the location. By the end they read only what ends
-- after the range starts.
CREATE INDEX "BookingItem_locationId_endAt_idx" ON "BookingItem"("locationId", "endAt");
CREATE INDEX "GroupSession_locationId_endAt_idx" ON "GroupSession"("locationId", "endAt");
