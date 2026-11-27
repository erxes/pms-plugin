/** A typed whole number held to `min`–`max`; anything that isn't a number is `min`. */
export const wholeIn = (typed: string, min: number, max: number) => {
  const value = Number.parseInt(typed, 10);

  return Number.isNaN(value) ? min : Math.min(max, Math.max(min, value));
};
