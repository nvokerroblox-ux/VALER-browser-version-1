import React from 'react';

/** Логотип VALER: скруглённый знак с буквой V. */
export function Logo({ size = 28 }) {
  const id = `lg${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-label="VALER">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d1450" /><stop offset="1" stopColor="#0a0820" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a78bfa" /><stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${id}a)`} />
      <path d="M13.5 15.5h11.4L32 37.5l7.1-22h11.4L38 50H26z" fill={`url(#${id}b)`} />
    </svg>
  );
}
