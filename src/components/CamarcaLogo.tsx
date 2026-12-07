import React from 'react';
import camarcaLogoAsset from '../assets/camarca-logo.png';

export const CAMARCA_LOGO_PUBLIC_URL = '/camarca-logo.png';
export const CAMARCA_LOGO_SRC = camarcaLogoAsset || CAMARCA_LOGO_PUBLIC_URL;

interface CamarcaLogoProps {
  className?: string;
  height?: number;
  showSubtitle?: boolean;
  framed?: boolean;
}

export const CamarcaLogo: React.FC<CamarcaLogoProps> = ({
  className = '',
  height = 76,
  framed = false,
}) => {
  return (
    <div
      className={`inline-flex items-center justify-center select-none ${
        framed ? 'bg-white rounded-xl p-1 shadow-sm border border-slate-200/80' : ''
      } ${className}`}
    >
      <img
        src={CAMARCA_LOGO_SRC}
        alt="CAMARCA Soluciones Logísticas"
        style={{ height: `${height}px`, width: 'auto' }}
        className="object-contain block shrink-0"
        draggable={false}
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallbackTried) {
            img.dataset.fallbackTried = '1';
            img.src = CAMARCA_LOGO_PUBLIC_URL;
          }
        }}
      />
    </div>
  );
};
