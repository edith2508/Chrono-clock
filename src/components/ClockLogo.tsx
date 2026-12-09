import React from 'react';

interface ClockLogoProps {
  className?: string;
}

export const ClockLogo: React.FC<ClockLogoProps> = ({className = 'w-6 h-6'}) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="512" height="512" rx="118" fill="#09090B" />
      <rect
        x="16"
        y="16"
        width="480"
        height="480"
        rx="104"
        fill="#111216"
        stroke="#27272A"
        strokeWidth="8"
      />
      <circle cx="256" cy="256" r="176" fill="#0A0A0D" stroke="#F59E0B" strokeWidth="22" />
      <line x1="256" y1="114" x2="256" y2="136" stroke="#F59E0B" strokeWidth="14" strokeLinecap="round" />
      <line x1="256" y1="376" x2="256" y2="398" stroke="#52525B" strokeWidth="12" strokeLinecap="round" />
      <line x1="114" y1="256" x2="136" y2="256" stroke="#52525B" strokeWidth="12" strokeLinecap="round" />
      <line x1="376" y1="256" x2="398" y2="256" stroke="#52525B" strokeWidth="12" strokeLinecap="round" />
      <line x1="256" y1="256" x2="188" y2="188" stroke="#FAFAFA" strokeWidth="22" strokeLinecap="round" />
      <line x1="256" y1="256" x2="344" y2="168" stroke="#F59E0B" strokeWidth="16" strokeLinecap="round" />
      <circle cx="256" cy="256" r="18" fill="#F59E0B" />
      <circle cx="256" cy="256" r="7" fill="#09090B" />
    </svg>
  );
};
