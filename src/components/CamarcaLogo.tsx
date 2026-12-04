import React from 'react';

export const CAMARCA_LOGO_SRC =
  '/assets/aistudio/Captura_de_pantalla_2025-04-25_090531_c263b134.png';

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
      />
    </div>
  );
};
