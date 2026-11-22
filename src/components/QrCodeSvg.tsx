import React, { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label: string;
  muted?: boolean;
}

/**
 * Renders a standards-compliant, camera-scannable SVG QR code completely offline
 * using a single combined SVG path for minimal DOM overhead.
 */
export const QrCodeSvg: React.FC<QrCodeSvgProps> = ({
  value,
  size = 188,
  label,
  muted = false,
}) => {
  const { viewBoxSize, pathData } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const moduleCount = qr.modules.size;
    const quietZone = 2;
    const totalSize = moduleCount + quietZone * 2;
    const commands: string[] = [];

    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (qr.modules.get(r, c)) {
          commands.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
        }
      }
    }

    return {
      viewBoxSize: totalSize,
      pathData: commands.join(''),
    };
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={`rounded-lg bg-white p-1.5 border border-[#263F35]/15 ${
        muted ? 'opacity-45' : 'opacity-100'
      }`}
    >
      <rect width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
      <path d={pathData} fill="#263F35" />
    </svg>
  );
};
