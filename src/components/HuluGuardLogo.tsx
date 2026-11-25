import { useAppLocale } from '../i18n/appLocale';

interface HuluGuardLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  tone?: 'light' | 'dark';
  compactMarkOnly?: boolean;
}

export const HULUGUARD_LOGO_SRC = '/assets/huluguard-mark.png';

export function HuluGuardLogo({
  size = 'md',
  showSubtitle = false,
  tone = 'light',
  compactMarkOnly = false,
}: HuluGuardLogoProps) {
  const { tr } = useAppLocale();

  const markSize =
    size === 'lg'
      ? 'h-16 w-16 sm:h-20 sm:w-20'
      : size === 'sm'
      ? 'h-10 w-10 sm:h-11 sm:w-11'
      : 'h-12 w-12 sm:h-14 sm:w-14';

  const titleSize =
    size === 'lg'
      ? 'text-2xl sm:text-3xl'
      : size === 'sm'
      ? 'text-lg sm:text-xl'
      : 'text-xl sm:text-2xl';

  const titleColor = tone === 'dark' ? 'text-[#F8F9F5]' : 'text-[#1B3B2B]';
  const subtitleColor = tone === 'dark' ? 'text-[#C8E3A6]' : 'text-[#5C6F63]';

  return (
    <div className="inline-flex min-w-0 items-center gap-2.5 sm:gap-3">
      <img
        src={HULUGUARD_LOGO_SRC}
        alt="Logo resmi HuluGuard"
        referrerPolicy="no-referrer"
        className={`shrink-0 object-contain drop-shadow-xs ${markSize}`}
      />
      {!compactMarkOnly && (
        <div className="min-w-0">
          <span
            className={`block font-extrabold leading-none tracking-[-0.025em] whitespace-nowrap ${titleSize} ${titleColor}`}
          >
            HuluGuard
          </span>
          {showSubtitle && (
            <span
              className={`mt-1 block text-[11px] font-semibold leading-snug tracking-[0.01em] break-words ${subtitleColor}`}
            >
              {tr('Menjaga Alam, Merawat Masa Depan.', 'Protecting Nature, Nurturing the Future.')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
