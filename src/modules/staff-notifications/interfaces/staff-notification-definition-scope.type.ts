/**
 * `location`: rows of one location. `brand`: a source without a location makes rows of the whole
 * brand (`locationId` null); the topic is a brand topic, the same in «Мои» of every location.
 */
export type StaffNotificationDefinitionScope = 'location' | 'brand';
