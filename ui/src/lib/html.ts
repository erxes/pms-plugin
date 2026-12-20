const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Text as HTML that shows it, never runs it. */
export const escapeHtml = (text: string) =>
  text.replaceAll(/[&<>"']/gu, (character) => ENTITIES[character] ?? character);
