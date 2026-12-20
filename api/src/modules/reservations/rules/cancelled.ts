/** The reason stored when a guest cancels on the website and gives none. */
export const CANCELLED_ONLINE = 'Cancelled by the guest on the website';

const ON_OTA = /^Cancelled on (?<ota>.+)$/s;

/** The reason stored when an OTA cancels its booking. */
export const cancelledOn = (ota: string) => `Cancelled on ${ota}`;

/** The OTA a stored reason names, when PMS wrote it for an OTA's cancellation. */
export const otaOfReason = (reason: string) => ON_OTA.exec(reason)?.groups?.ota;
