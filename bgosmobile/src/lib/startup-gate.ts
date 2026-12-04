import { useSyncExternalStore } from 'react';

let splashOverlayActive = false;
let splashOverlaySettled = false;
let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

/**
 * Registers that the root animated splash overlay is currently covering the app.
 * Installs a safety ceiling so startup prompts can never remain permanently gated.
 */
export function markSplashOverlayActive() {
  if (splashOverlayActive && splashOverlaySettled) return;
  splashOverlayActive = true;
  splashOverlaySettled = false;
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
  }
  fallbackTimer = setTimeout(() => {
    markSplashOverlaySettled();
  }, 4500);
  notifyListeners();
}

/**
 * Marks the root animated splash overlay as dismissed and unmounted so Home
 * startup prompts/modals can present safely without racing the overlay.
 */
export function markSplashOverlaySettled() {
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  if (splashOverlaySettled && splashOverlayActive) return;
  splashOverlayActive = true;
  splashOverlaySettled = true;
  notifyListeners();
}

export function isStartupOverlaySettled(): boolean {
  return !splashOverlayActive || splashOverlaySettled;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React hook returning true once the launch splash overlay is no longer blocking
 * the screen (or immediately in environments where the splash overlay never mounted).
 */
export function useStartupOverlaySettled(): boolean {
  return useSyncExternalStore(subscribe, isStartupOverlaySettled, isStartupOverlaySettled);
}
