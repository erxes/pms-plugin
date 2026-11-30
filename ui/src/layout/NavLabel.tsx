/**
 * A sidebar link's label as written, "Arrivals and departures": core's default label
 * capitalizes every word, which reads wrong in English and in Mongolian.
 */
export const NavLabel = ({ children }: { children: string }) => (
  <span className="min-w-0 flex-1 truncate">{children}</span>
);
