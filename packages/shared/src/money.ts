import Decimal from 'decimal.js';

export type MoneyInput = string | number | Decimal;
export interface LineInput { quantity: MoneyInput; unitPrice: MoneyInput; discountPct?: MoneyInput; taxRate?: MoneyInput }

const round = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Decimal-safe totals. Each line is rounded to paise, so the printed lines always add up to the printed total. */
export function calcTotals(lines: LineInput[]) {
  let subtotal = new Decimal(0), discount = new Decimal(0), tax = new Decimal(0);
  const lineTotals = lines.map((l) => {
    const gross = round(new Decimal(l.quantity || 0).mul(l.unitPrice || 0));
    const off = round(gross.mul(l.discountPct || 0).div(100));
    const net = gross.sub(off);
    const t = round(net.mul(l.taxRate || 0).div(100));
    subtotal = subtotal.add(gross); discount = discount.add(off); tax = tax.add(t);
    return net.add(t).toFixed(2);
  });
  return { subtotal: subtotal.toFixed(2), discount: discount.toFixed(2), tax: tax.toFixed(2), total: subtotal.sub(discount).add(tax).toFixed(2), lineTotals };
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const formatINR = (v: MoneyInput | null | undefined) => (v === null || v === undefined || v === '' ? '-' : inr.format(Number(v)));
export function formatINRShort(v: MoneyInput): string {
  const n = Number(v);
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return inr.format(Math.round(n));
}
