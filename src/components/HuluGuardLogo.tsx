interface HuluGuardLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  tone?: 'light' | 'dark';
  compactMarkOnly?: boolean;
}

export const HULUGUARD_LOGO_SRC =
  '/assets/aistudio/WhatsApp_Image_2026-11-24_at_7.47.14_PM_09fc9050.jpeg';

export function HuluGuardLogo({
  size = 'md',
  showSubtitle = false,
  tone = 'light',
  compactMarkOnly = false,
}: HuluGuardLogoProps) {
  const boxSize =
    size === 'lg'
      ? 'h-16 w-16 rounded-2xl p-1.5'
      : size === 'sm'
      ? 'h-9 w-9 rounded-xl p-1'
      : 'h-11 w-11 rounded-xl p-1';

  const titleSize =
    size === 'lg'
      ? 'text-2xl sm:text-3xl'
      : size === 'sm'
      ? 'text-lg'
      : 'text-xl sm:text-2xl';

  const titleColor = tone === 'dark' ? 'text-[#F8F9F5]' : 'text-[#1B3B2B]';
  const subtitleColor = tone === 'dark' ? 'text-[#C8E3A6]' : 'text-[#5C6F63]';

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0">
      <div
        className={`flex shrink-0 items-center justify-center overflow-hidden border border-[#DCE3D6] bg-[#F8F9F5] shadow-2xs ${boxSize}`}
      >
        <img
          src={HULUGUARD_LOGO_SRC}
          alt="Logo resmi HuluGuard"
          referrerPolicy="no-referrer"
          className="h-full w-full rounded-lg object-cover"
        />
      </div>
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
