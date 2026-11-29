import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BgosBrand, BgosRibbonIcon } from '@/components/bgos/brand';
import Landing from '../apps/bgos/app/landing';

vi.mock('next/dynamic', () => ({
  default: () => function MockDynamic() {
    return null;
  },
}));

describe('BGOS unified brand logo and website header', () => {
  afterEach(() => {
    cleanup();
  });

  it('ships identical unified logo and light icon assets across web, apps/bgos, and bgosmobile', () => {
    const root = process.cwd();
    const pairedFiles = [
      'brand-lockup-header.png',
      'primary-logo.png',
      'primary-logo-dark.png',
      'icon-squircle.png',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'apple-touch-icon.png',
      'favicon.ico',
      'og-image.png',
      'manifest.webmanifest',
    ];

    for (const file of pairedFiles) {
      const rootBuf = fs.readFileSync(path.join(root, 'public/bgos', file));
      const appBuf = fs.readFileSync(path.join(root, 'apps/bgos/public/bgos', file));
      expect(Buffer.compare(rootBuf, appBuf)).toBe(0);
    }

    expect(
      Buffer.compare(
        fs.readFileSync(path.join(root, 'public/bgos/icon-squircle.png')),
        fs.readFileSync(path.join(root, 'bgosmobile/assets/icon-squircle.png')),
      ),
    ).toBe(0);
    expect(
      Buffer.compare(
        fs.readFileSync(path.join(root, 'public/bgos/primary-logo.png')),
        fs.readFileSync(path.join(root, 'bgosmobile/assets/primary-logo.png')),
      ),
    ).toBe(0);
    expect(fs.existsSync(path.join(root, 'bgosmobile/assets/adaptive-icon.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'bgosmobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.webp'))).toBe(true);
  });

  it('renders the unified lockup and light squircle icon inside BgosBrand', () => {
    const { container } = render(
      <div>
        <BgosBrand size={52} />
        <BgosRibbonIcon size={36} />
      </div>,
    );

    const imgs = container.querySelectorAll('img');
    expect(imgs[0]?.getAttribute('src')).toContain('/bgos/primary-logo.png?v=20261130');
    expect(imgs[0]?.getAttribute('width')).toBe('58');
    expect(imgs[0]?.getAttribute('height')).toBe('52');
    expect(imgs[1]?.getAttribute('src')).toContain('/bgos/icon-squircle.png?v=20261130');
  });

  it('renders the redesigned BGOS website header with unified logo, QR trigger, and mobile drawer CTAs', () => {
    render(<Landing />);

    const headerLogo = screen.getAllByAltText(/bgos — grow your local business/i)[0];
    expect(headerLogo.getAttribute('src')).toContain('/bgos/brand-lockup-header.png?v=20261130');

    expect(screen.getByRole('navigation', { name: /main navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /scan qr/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /get bgos app/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /open mobile navigation/i }));
    const mobileNav = screen.getByRole('navigation', { name: /mobile navigation/i });
    expect(mobileNav).toHaveTextContent('Install BGOS on Google Play');
    expect(mobileNav).toHaveTextContent('Scan QR');
    expect(mobileNav).toHaveTextContent('Open App');
  });
});
