'use client';

import React from 'react';
import Image from 'next/image';

/**
 * Official BGOS App Icon Component
 * Light mint-white (#F7FAF8) squircle enclosing the flat BGOS mascot, storefront awning, and growth wordmark.
 */
export function BgosRibbonIcon({ size = 36, className = '' }: { size?: number; className?: string }) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative shrink-0 flex items-center justify-center ${className}`}
    >
      <Image
        src="/bgos/icon-squircle.png?v=20261202"
        alt="BGOS Icon"
        width={size}
        height={size}
        loading="eager"
        unoptimized
        className="size-full object-contain"
      />
    </div>
  );
}

/**
 * BGOS Brand Identity Component
 * =============================
 * Renders the unified BGOS logo lockup (/bgos/primary-logo.png)
 * featuring the mascot + swoosh, BGOS growth-arrow wordmark, and tagline,
 * or the compact squircle icon when collapsed.
 */
export function BgosBrand({
  compact = false,
  className = '',
  inverted = false,
  themeAdaptive = false,
  size = 52,
}: {
  compact?: boolean;
  className?: string;
  inverted?: boolean;
  themeAdaptive?: boolean;
  size?: number;
}) {
  if (compact) {
    return <BgosRibbonIcon size={size} className={className} />;
  }

  // Unified primary lockup natural aspect ratio: 1020 x 454
  const width = Math.round((size * 1020) / 454);

  if (themeAdaptive && !inverted) {
    return (
      <span className={`bgos-logo inline-flex items-center shrink-0 ${className}`}>
        <Image
          src="/bgos/primary-logo.png?v=20261202"
          alt="BGOS — Grow your local business"
          width={width}
          height={size}
          loading="eager"
          unoptimized
          style={{ width, height: size }}
          className="object-contain dark:hidden"
        />
        <Image
          src="/bgos/primary-logo-dark.png?v=20261202"
          alt="BGOS — Grow your local business"
          width={width}
          height={size}
          loading="eager"
          unoptimized
          style={{ width, height: size }}
          className="hidden object-contain dark:block"
        />
      </span>
    );
  }

  return (
    <span className={`bgos-logo inline-flex items-center shrink-0 ${className}`}>
      <Image
        src={inverted ? '/bgos/primary-logo-dark.png?v=20261202' : '/bgos/primary-logo.png?v=20261202'}
        alt="BGOS — Grow your local business"
        width={width}
        height={size}
        loading="eager"
        unoptimized
        style={{ width, height: size }}
        className="object-contain"
      />
    </span>
  );
}
