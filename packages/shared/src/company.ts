/** The fixed development credit. Not editable in Settings: an organization renaming itself must not change who built the product. */
export const DEVELOPER = { name: 'Nexzware TechWorks', website: 'https://nexzware.com/' } as const;

/** The company's own details. Used only as defaults: administrators change them in Settings → Company. */
export const COMPANY = {
  name: 'Nexzware', productName: 'Telecalling CRM', tagline: '',
  website: 'https://nexzware.com/', phone: '+91 97910 70214', telegram: '+91 97910 70214', email: 'hello@nexzware.com',
  address: '32/20, Railway Colony 3rd Street, Aminjikarai, Chennai 600 029, India', location: 'Chennai, Tamil Nadu, India',
  timezone: 'Asia/Kolkata', currency: 'INR', primaryColor: '#2563EB', accentColor: '#0F172A',
} as const;
/** DD/MM/YYYY in the organization's time zone. */
export const formatDay = (v: Date | string | null | undefined, tz: string = COMPANY.timezone) => (v ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(v)) : '-');
/** DD/MM/YYYY, 04:30 PM. */
export const formatDayTime = (v: Date | string | null | undefined, tz: string = COMPANY.timezone) => (v ? `${formatDay(v, tz)}, ${new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(v)).toUpperCase()}` : '-');
/** Money for documents in the organization's currency. Rupees as "Rs." because PDF base fonts have no ₹ sign. */
export function formatMoney(v: number | string | { toString(): string } | null | undefined, currency = 'INR', pdf = false) {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(String(v));
  if (currency === 'INR') { const s = n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return pdf ? `Rs. ${s}` : `₹${s}`; }
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: pdf ? 'code' : 'symbol' }).format(n);
}
