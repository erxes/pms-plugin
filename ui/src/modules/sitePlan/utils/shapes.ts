import type { Point } from '@pms/api/outline';

/** A steady number from 0 to 1 for each `index`, so a drawing never changes between renders. */
export const scatterOf = (id: string) => {
  const seed = Array.from(id).reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);

  return (index: number) => {
    const wave = Math.sin(seed * 12.9898 + index * 78.233) * 43_758.5453;

    return wave - Math.floor(wave);
  };
};

/** A closed path that bends smoothly through every point (Catmull-Rom as Bézier curves). */
export const smoothPath = (points: Point[]) => {
  const at = (index: number) => points.at(index % points.length) ?? { x: 0, y: 0 };

  const curves = points.map((from, index) => {
    const [before, to, after] = [at(index + points.length - 1), at(index + 1), at(index + 2)];
    const lead = `${from.x + (to.x - before.x) / 6} ${from.y + (to.y - before.y) / 6}`;
    const trail = `${to.x - (after.x - from.x) / 6} ${to.y - (after.y - from.y) / 6}`;

    return `C ${lead} ${trail} ${to.x} ${to.y}`;
  });

  return `M ${at(0).x} ${at(0).y} ${curves.join(' ')} Z`;
};

/** A treetop about (0, 0) with a radius of 1: round lobes, or a conifer's points. */
export const crownPath = (lobes: number, dip: number) =>
  Array.from({ length: lobes * 2 }, (_, index) => {
    const angle = (index * Math.PI) / lobes;
    const radius = index % 2 ? dip : 1;

    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });

export const linePath = (points: Point[]) =>
  `${points.map(({ x, y }, index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ')} Z`;

/** A long river's banks about (0, 0): they wander, and its round ends reach past the box. */
const riverBanks = (length: number, breadth: number, random: (index: number) => number) => {
  const steps = Math.max(3, Math.round(length / 5));
  const reach = breadth * 0.35;

  const side = (from: number, sign: number) =>
    Array.from({ length: steps + 1 }, (_, index) => ({
      x: sign * (index / steps - 0.5) * length,
      y: -sign * (breadth / 2) * (1.04 + random(from + index) * 0.16),
    }));

  return [
    ...side(0, 1),
    { x: length / 2 + reach, y: 0 },
    ...side(steps + 1, -1),
    { x: -length / 2 - reach, y: 0 },
  ];
};

/** Pushes a circle's sine or cosine out towards a box's. */
const bend = (value: number) => Math.sign(value) * Math.abs(value) ** 0.75;

/** A lake's shore about (0, 0): a rounded box that wanders a little. */
const lakeShore = (length: number, breadth: number, random: (index: number) => number) =>
  Array.from({ length: 14 }, (_, index) => {
    const angle = (index * Math.PI) / 7;
    const reach = 0.92 + random(index) * 0.12;

    return {
      x: (bend(Math.cos(angle)) * reach * length) / 2,
      y: (bend(Math.sin(angle)) * reach * breadth) / 2,
    };
  });

/** Water about (0, 0), lying along x: a river when it is long, else a lake. */
export const shoreOf = (length: number, breadth: number, random: (index: number) => number) =>
  smoothPath(
    length >= breadth * 3
      ? riverBanks(length, breadth, random)
      : lakeShore(length, breadth, random),
  );
