import { COMPANY, DEVELOPER } from '@nexzware/shared';

/**
 * The product's built-in identity. Company contact details come from Settings → Company at run time;
 * these values are the fallback and the files the app ships with. Rebuild the images with
 * `node apps/web/scripts/brand-assets.mjs` after replacing apps/web/branding/telecalling-crm-logo-source.png.
 */
export const branding = {
  appName: COMPANY.productName,
  logo: '/branding/telecalling-crm-logo.png',
  logoDark: '/branding/telecalling-crm-logo-dark.png',
  /** Width ÷ height of the wordmark files, so they keep their proportions. */
  logoRatio: 2072 / 394,
  icon: '/branding/telecalling-crm-icon.png',
  developer: DEVELOPER.name,
  developerWebsite: DEVELOPER.website,
  website: COMPANY.website,
  email: COMPANY.email,
  phone: COMPANY.phone,
  address: COMPANY.address,
} as const;
