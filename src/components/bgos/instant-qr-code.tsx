'use client';

import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';

export interface InstantQrMatrix {
  size: number;
  modules: Uint8Array | boolean[];
}

/**
 * Generates QR matrix synchronously on first render (SSR + initial mount) so QR
 * tools never appear empty until a user types or edits an input.
 */
export function buildQrSvgPaths(value: string): { size: number; path: string } | null {
  const clean = value.trim();
  if (!clean) return null;
  try {
    const qr = QRCode.create(clean, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const cmds: string[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (qr.modules.get(x, y)) {
          cmds.push(`M${x},${y}h1v1h-1z`);
        }
      }
    }
    return { size, path: cmds.join('') };
  } catch {
    return null;
  }
}

export function useQrPngDataUrl(value: string, width = 520): string {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    const clean = value.trim();
    if (!clean) {
      setDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(clean, {
      width,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value, width]);

  return dataUrl;
}

export function InstantQrSvg({
  value,
  alt,
  className = 'h-44 w-44 rounded-xl border border-slate-200 bg-white p-2',
}: {
  value: string;
  alt: string;
  className?: string;
}) {
  const svgData = useMemo(() => buildQrSvgPaths(value), [value]);
  if (!svgData) return null;
  const margin = 2;
  const viewSize = svgData.size + margin * 2;
  return (
    <svg
      role="img"
      aria-label={alt}
      viewBox={`-${margin} -${margin} ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect x={-margin} y={-margin} width={viewSize} height={viewSize} fill="#ffffff" />
      <path d={svgData.path} fill="#0f172a" />
    </svg>
  );
}
