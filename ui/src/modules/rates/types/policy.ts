export interface Tier {
  withinDays: number;
  penaltyPercent: number;
}

export interface Row extends Tier {
  key: string;
}
