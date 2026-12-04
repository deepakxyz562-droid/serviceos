import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('bgosmobile Home screen touch/scroll modal & splash safety', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
  });

  it('tracks splash overlay lifecycle and auto-settles via safety timeout in startup-gate', async () => {
    vi.useFakeTimers();
    const gate = await import('../bgosmobile/src/lib/startup-gate');

    expect(gate.isStartupOverlaySettled()).toBe(true);

    gate.markSplashOverlayActive();
    expect(gate.isStartupOverlaySettled()).toBe(false);

    vi.advanceTimersByTime(4500);
    expect(gate.isStartupOverlaySettled()).toBe(true);

    // Once settled, subsequent remount calls stay settled cleanly.
    gate.markSplashOverlayActive();
    expect(gate.isStartupOverlaySettled()).toBe(true);

    // Fresh module lifecycle: explicit markSplashOverlaySettled clears the gate immediately.
    vi.resetModules();
    const freshGate = await import('../bgosmobile/src/lib/startup-gate');
    freshGate.markSplashOverlayActive();
    expect(freshGate.isStartupOverlaySettled()).toBe(false);
    freshGate.markSplashOverlaySettled();
    expect(freshGate.isStartupOverlaySettled()).toBe(true);
  });

  it('mounts all Home modals outside </Screen> and prevents simultaneous Launch Offer + Push prompt modals', () => {
    const src = readRepoFile('bgosmobile/app/(tabs)/index.tsx');
    const closeScreenIdx = src.indexOf('</Screen>');
    expect(closeScreenIdx).toBeGreaterThan(0);

    for (const modalTag of [
      '<GrowthActionSheet',
      '<ReviewRequestSheet',
      '<QuickAddCustomerModal',
      '<AiAgentUpdatesSheet',
      '<TutorialVideoModal',
      '<PushPromptModal',
    ]) {
      const idx = src.lastIndexOf(modalTag);
      expect(idx).toBeGreaterThan(closeScreenIdx);
    }

    expect(src).toContain('useStartupOverlaySettled()');
    expect(src).toContain('if (!startupSettled) return;');
    expect(src).toContain('{launchOffer?.isActiveNow && launchOfferPopupOpen ? (');
    expect(src).toContain('offerAutoResolved &&');
    expect(src).toContain('!launchOfferPopupOpen &&');
    expect(src).toContain("router.push('/my-plan')");
  });

  it('guards all Home modal components on !visible and avoids nested Modal inside QuickAddCustomerModal', () => {
    for (const rel of [
      'bgosmobile/src/components/gbp/growth-action-sheet.tsx',
      'bgosmobile/src/components/gbp/review-request.tsx',
      'bgosmobile/src/components/gbp/ai-agent-updates-sheet.tsx',
      'bgosmobile/src/components/gbp/tutorial-video-modal.tsx',
      'bgosmobile/src/components/gbp/quick-add-customer-modal.tsx',
      'bgosmobile/src/components/ui.tsx',
    ]) {
      expect(readRepoFile(rel)).toContain('if (!visible) return null;');
    }

    const quickAdd = readRepoFile('bgosmobile/src/components/gbp/quick-add-customer-modal.tsx');
    const modalTags = quickAdd.match(/<Modal\b/g) || [];
    expect(modalTags).toHaveLength(1);
    expect(quickAdd).toContain('styles.countryPickerOverlay');

    const urgentReview = readRepoFile('bgosmobile/src/components/gbp/urgent-review-card.tsx');
    expect(urgentReview).toContain('{countryPickerOpen ? (');
  });

  it('releases splash overlay pointerEvents when dismissing and gates PushPromptModal behind enabled', () => {
    const splash = readRepoFile('bgosmobile/src/components/navigation/animated-splash-overlay.tsx');
    expect(splash).toContain("pointerEvents={ready || dismissing ? 'none' : 'auto'}");
    expect(splash).toContain('markSplashOverlayActive()');
    expect(splash).toContain('markSplashOverlaySettled()');

    const pushPrompt = readRepoFile('bgosmobile/src/components/notifications/push-prompt.tsx');
    expect(pushPrompt).toContain('if (!enabled || sessionPromptShown) return;');
    expect(pushPrompt).toContain('onVisibilityChange?.(visible);');
  });
});
