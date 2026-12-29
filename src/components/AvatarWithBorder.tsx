import { User } from 'lucide-react';
import type { AvatarBorderId, ShopColorId } from '../types';
import { getShopColorHex } from '../lib/cosmetics';

interface AvatarWithBorderProps {
  avatarDataUrl: string | null;
  username: string;
  borderId?: AvatarBorderId;
  borderColor?: ShopColorId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const DOTS_18 = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2;
  return {
    cx: 50 + Math.cos(angle) * 46.5,
    cy: 50 + Math.sin(angle) * 46.5,
  };
});

const TWINKLE_STARS_8 = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2 - Math.PI / 2;
  const cx = 50 + Math.cos(angle) * 46;
  const cy = 50 + Math.sin(angle) * 46;
  const rOuter = i % 2 === 0 ? 5.8 : 4.2;
  const rInner = i % 2 === 0 ? 2.0 : 1.5;
  const pts: string[] = [];
  for (let p = 0; p < 8; p++) {
    const a = (p / 8) * Math.PI * 2;
    const rad = p % 2 === 0 ? rOuter : rInner;
    pts.push(`${(cx + Math.cos(a) * rad).toFixed(2)},${(cy + Math.sin(a) * rad).toFixed(2)}`);
  }
  return {
    key: i,
    points: pts.join(' '),
    alt: i % 2 === 1,
    fill: i % 2 === 0 ? '#FACC15' : '#FEF08A',
  };
});

export function AvatarWithBorder({
  avatarDataUrl,
  username,
  borderId = 'default',
  borderColor = 'default',
  size = 'sm',
  className = '',
}: AvatarWithBorderProps) {
  const sizeClass =
    size === 'xs'
      ? 'h-8 w-8'
      : size === 'sm'
        ? 'h-12 w-12'
        : size === 'md'
          ? 'h-14 w-14'
          : 'h-24 w-24';

  const iconSize = size === 'xs' ? 15 : size === 'sm' ? 20 : size === 'md' ? 24 : 36;
  const customHex = getShopColorHex(borderColor);
  const hasCustomBorder = borderId !== 'default';
  const insetClass = hasCustomBorder
    ? size === 'xs'
      ? 'p-[2.5px]'
      : size === 'lg'
        ? 'p-[5px]'
        : 'p-[3.5px]'
    : '';

  return (
    <div className={`relative inline-flex shrink-0 items-center justify-center ${sizeClass} ${insetClass} ${className}`}>
      <div
        className={`flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#16181D] ${
          hasCustomBorder ? 'border border-white/[0.08]' : 'border border-white/[0.14]'
        }`}
        style={
          !hasCustomBorder && customHex
            ? { borderColor: customHex, borderWidth: size === 'lg' ? '3px' : '2px' }
            : undefined
        }
      >
        {avatarDataUrl ? (
          <img
            src={avatarDataUrl}
            alt={username}
            className="h-full w-full object-cover"
          />
        ) : (
          <User size={iconSize} className="text-[#A1A5B0]" />
        )}
      </div>

      {borderId === 'dotted' && (
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {DOTS_18.map((d, idx) => (
            <circle
              key={idx}
              cx={d.cx}
              cy={d.cy}
              r={size === 'xs' ? 3.2 : 2.6}
              fill={customHex ?? '#F4F3EF'}
            />
          ))}
        </svg>
      )}

      {borderId === 'dotted-line' && (
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <circle
            cx="50"
            cy="50"
            r="46.5"
            fill="none"
            stroke={customHex ?? '#E8553A'}
            strokeWidth={size === 'xs' ? 4.5 : 3.5}
            strokeDasharray="9 5.5"
            strokeLinecap="round"
          />
        </svg>
      )}

      {borderId === 'twinkle-star' && (
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke={customHex ? `${customHex}66` : 'rgba(250, 204, 21, 0.35)'}
            strokeWidth="1.8"
          />
          {TWINKLE_STARS_8.map((s) => (
            <polygon
              key={s.key}
              points={s.points}
              fill={customHex ?? s.fill}
              className={s.alt ? 'animate-twinkle-star-alt' : 'animate-twinkle-star'}
            />
          ))}
        </svg>
      )}
    </div>
  );
}
