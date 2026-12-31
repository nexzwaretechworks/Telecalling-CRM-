import { cn } from '@nexzware/ui';
import { branding } from '@/lib/branding';

const uploaded = (stamp: string) => `/api/v1/public/brand/logo?v=${stamp}`;

/** The square mark: a logo uploaded in Settings → Company, otherwise the Telecalling CRM handset. Decorative; give the link around it a name. */
export function AppIcon({ logo, className }: { logo?: string | null; className?: string }) {
  return <img src={logo ? uploaded(logo) : branding.icon} alt="" className={cn('object-contain', className)} />;
}

/**
 * The full logo. The built-in wordmark already says "Telecalling CRM", so no text is added next to it.
 * An uploaded logo, or a renamed product, shows the mark with the product name beside it instead.
 * `height` is in pixels; the width follows the logo's own proportions.
 */
export function AppLogo({ logo, productName = branding.appName, height = 32, className, theme = 'auto' }: { logo?: string | null; productName?: string; height?: number; className?: string; theme?: 'auto' | 'light' }) {
  if (!logo && productName === branding.appName) {
    const size = { height, width: Math.round(height * branding.logoRatio) };
    return (
      <span className={cn('inline-flex shrink-0', className)} style={size}>
        <img src={branding.logo} alt={productName} {...size} className={cn('object-contain', theme === 'auto' && 'dark:hidden')} />
        {theme === 'auto' && <img src={branding.logoDark} alt={productName} {...size} className="hidden object-contain dark:block" />}
      </span>
    );
  }
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2.5', className)}>
      <span className="inline-flex shrink-0" style={{ width: height, height }}><AppIcon logo={logo} className="size-full" /></span>
      <span className="truncate font-bold text-ink" style={{ fontSize: Math.round(height * 0.55) }}>{productName}</span>
    </span>
  );
}
