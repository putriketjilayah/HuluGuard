import React from 'react';

interface MountainAccentProps {
  className?: string;
}

export const MountainAccent: React.FC<MountainAccentProps> = ({ className = '' }) => {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden ${className}`}
    >
      <svg
        viewBox="0 0 800 180"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full object-cover"
        preserveAspectRatio="xMidYMax slice"
      >
        {/* Distant mist ridge */}
        <path
          d="M0 154C110 132 195 118 290 130C380 142 440 108 545 118C645 128 715 144 800 132V180H0V154Z"
          fill="#EAE9DD"
        />
        {/* Mid-ground sage slope */}
        <path
          d="M0 162C95 146 185 132 280 146C365 158 475 128 585 140C675 150 740 158 800 150V180H0V162Z"
          fill="#AAB5A0"
          fillOpacity="0.45"
        />
        {/* Quiet pine ridge silhouettes */}
        <g fill="#263F35" fillOpacity="0.22">
          <path d="M84 152L91 134L98 152H84Z" />
          <path d="M103 154L111 129L119 154H103Z" />
          <path d="M124 155L130 138L136 155H124Z" />
          <path d="M624 148L632 126L640 148H624Z" />
          <path d="M645 150L651 134L657 150H645Z" />
          <path d="M663 152L671 128L679 152H663Z" />
        </g>
        {/* Soft foreground mist line */}
        <path
          d="M0 168C180 158 320 172 510 162C635 156 725 164 800 160V180H0V168Z"
          fill="#F7F5ED"
          fillOpacity="0.72"
        />
      </svg>
    </div>
  );
};
