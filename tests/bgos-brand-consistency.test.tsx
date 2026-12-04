import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BgosBrand, BgosRibbonIcon } from '@/components/bgos/brand';
import Landing from '../apps/bgos/app/landing';
import BgosLinkInBioPage from '@/app/bgos-site/link-in-bio/page';
import BgosLinktreeAlternativePage from '@/app/bgos-site/linktree-alternative/page';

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

    expect(fs.existsSync(path.join(root, 'public/bgos/icon-squircle.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'bgosmobile/assets/icon-squircle.png'))).toBe(true);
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
    expect(imgs[0]?.getAttribute('src')).toMatch(/\/bgos\/primary-logo\.png\?v=/);
    expect(imgs[0]?.getAttribute('width')).toBe('117');
    expect(imgs[0]?.getAttribute('height')).toBe('52');
    expect(imgs[1]?.getAttribute('src')).toMatch(/\/bgos\/icon-squircle\.png\?v=/);
  });

  it('renders the redesigned BGOS website header with unified logo, web trial CTAs, and mobile drawer actions', () => {
    render(<Landing />);

    const headerLogo = screen.getAllByAltText(/bgos — grow your local business/i)[0];
    expect(headerLogo.getAttribute('src')).toMatch(/\/bgos\/brand-lockup-header\.png\?v=/);

    expect(screen.getByRole('navigation', { name: /main navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute('href', '/?auth=login');
    expect(screen.getAllByRole('button', { name: /start free trial/i }).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /open mobile navigation/i }));
    const mobileNav = screen.getByRole('navigation', { name: /mobile navigation/i });
    expect(mobileNav).toHaveTextContent('How It Works');
    expect(mobileNav).toHaveTextContent('Start Free Trial');
    expect(mobileNav).toHaveTextContent('Log In');
    expect(mobileNav).toHaveTextContent('Scan App QR');

    // Verify annual pricing toggle updates displayed INR prices cleanly
    fireEvent.click(screen.getByRole('button', { name: /annual/i }));
    expect(screen.getByText('₹1,199')).toBeInTheDocument();

    // Verify Link-in-Bio showcase tab & SEO cross-links
    fireEvent.click(screen.getByRole('tab', { name: /link in bio \+ upi/i }));
    expect(screen.getByText(/bgos\.site\/fest-club \(Bio Card\)/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /explore link in bio/i })).toHaveAttribute('href', '/link-in-bio');
    const vsLinks = screen.getAllByRole('link', { name: /bgos vs\. linktree/i });
    expect(vsLinks.length).toBeGreaterThanOrEqual(2);
    expect(vsLinks[0]).toHaveAttribute('href', '/linktree-alternative');
  });

  it('renders dedicated /link-in-bio and /linktree-alternative SEO marketing pages cleanly', () => {
    render(<BgosLinkInBioPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: /one link in bio for your content/i }),
    ).toBeInTheDocument();
    cleanup();

    render(<BgosLinktreeAlternativePage />);
    expect(
      screen.getByRole('heading', { level: 1, name: /free linktree alternative/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /bgos free card/i })).toBeInTheDocument();
  });
});
