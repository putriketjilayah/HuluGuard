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
  const markSize =
    size === 'lg'
      ? 'h-20 w-20 sm:h-24 sm:w-24'
      : size === 'sm'
      ? 'h-12 w-12'
      : 'h-14 w-14';

  const titleSize =
    size === 'lg'
      ? 'text-2xl sm:text-3xl'
      : size === 'sm'
      ? 'text-lg sm:text-xl'
      : 'text-xl sm:text-2xl';

  const titleColor = tone === 'dark' ? 'text-[#F8F9F5]' : 'text-[#1B3B2B]';
  const subtitleColor = tone === 'dark' ? 'text-[#C8E3A6]' : 'text-[#5C6F63]';

  return (
    <div className="inline-flex items-center gap-3 shrink-0">
      <img
        src={HULUGUARD_LOGO_SRC}
        alt="Logo resmi HuluGuard"
        referrerPolicy="no-referrer"
        className={`shrink-0 object-contain drop-shadow-xs ${markSize}`}
      />
      {!compactMarkOnly && (
        <div className="min-w-0">
          <span
            className={`block font-extrabold leading-none tracking-tight whitespace-nowrap ${titleSize} ${titleColor}`}
          >
            HuluGuard
          </span>
          {showSubtitle && (
            <span
              className={`mt-1 block text-[10px] font-semibold uppercase tracking-[0.14em] whitespace-nowrap ${subtitleColor}`}
            >
              Jaga Alam, Jaga Langkah
            </span>
          )}
        </div>
      )}
    </div>
  );
}
