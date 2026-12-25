export const MOTIVE_MIN = -100;
export const MOTIVE_MAX = 100;
export const MOTIVE_SPAN = MOTIVE_MAX - MOTIVE_MIN;
export const motiveToPercent = (value: number) => Math.round(((value - MOTIVE_MIN) / MOTIVE_SPAN) * 100);
export const clampMotive = (value: number) => Math.max(MOTIVE_MIN, Math.min(MOTIVE_MAX, value));
