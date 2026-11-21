/** PMS can show the guest name it already has. Opening the core record needs its own permission. */
export const contactIdFor = (id: string | null, permissions: readonly string[] = []) =>
  permissions.includes('contacts.view') ? id : null;
