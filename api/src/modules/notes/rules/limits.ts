/** The longest note, the limit the old free-text notes fields had, so every old note fits. */
export const NOTE_MAX = 5000;

/** What starts the reservation note a check-in's notes field adds. */
export const CHECK_IN_PREFIX = 'Check-in: ';

/** The longest notes a check-in takes, so its note with the prefix stays within `NOTE_MAX`. */
export const CHECK_IN_NOTE_MAX = NOTE_MAX - CHECK_IN_PREFIX.length;
