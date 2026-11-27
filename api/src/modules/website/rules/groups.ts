/**
 * What a property's website may call, in the order Settings › Website API lists them. Plain
 * constants with no runtime imports, so the UI lists the same groups the API accepts.
 */
export const WEBSITE_GROUPS = ['catalog', 'availability', 'booking', 'restaurant'] as const;
