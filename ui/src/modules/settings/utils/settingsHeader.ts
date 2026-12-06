/** A settings page's title: the section, then the property whose settings it shows. */
export const settingsHeading = (section: string, propertyName: string) =>
  `${section} · ${propertyName}`;

/** Keys the settings form, so switching property remounts it and no value of one stays in another. */
export const settingsFormKey = (propertyId: string, section: string) => `${propertyId}:${section}`;
