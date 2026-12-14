import Decimal from 'decimal.js';

export const Money = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -30,
  toExpPos: 30,
});

export const MONEY_SCALE = 2;

export function toMoney(value: Decimal.Value): string {
  return new Money(value).toFixed(MONEY_SCALE);
}
