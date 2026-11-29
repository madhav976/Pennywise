'use client';

import { useEffect, useRef, useState } from 'react';

export const KEYBOARD_HEIGHT_THRESHOLD_PX = 120;

export interface MobileKeyboardSnapshotInput {
  isMobileViewport: boolean;
  isEditableFocused: boolean;
  baselineHeight: number;
  layoutInnerHeight: number;
  visualViewportHeight: number;
  visualViewportOffsetTop: number;
}

export interface MobileKeyboardViewportState {
  isKeyboardOpen: boolean;
  visualViewportTop: number;
  visualViewportHeight: number;
  visualBottomPx: number;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

export function isEditableElement(el: Element | null): boolean {
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA') {
    return !(el as HTMLTextAreaElement).readOnly && !(el as HTMLTextAreaElement).disabled;
  }
  if (tag === 'INPUT') {
    const input = el as HTMLInputElement;
    const type = (input.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type) && !input.readOnly && !input.disabled;
  }
  if ((el as HTMLElement).isContentEditable) {
    return true;
  }
  return false;
}

/**
 * Pure, deterministic calculation for whether a mobile virtual keyboard is currently open
 * and the exact Y coordinate (`visualBottomPx` in layout-viewport coordinates) of the
 * top edge of the virtual keyboard across Brave Android, Chrome Android, iOS Safari,
 * and Capacitor Android WebView.
 */
export function computeMobileKeyboardState(
  input: MobileKeyboardSnapshotInput
): MobileKeyboardViewportState {
  const {
    isMobileViewport,
    isEditableFocused,
    baselineHeight,
    layoutInnerHeight,
    visualViewportHeight,
    visualViewportOffsetTop,
  } = input;

  const visualBottomPx = Math.round(visualViewportOffsetTop + visualViewportHeight);

  if (!isMobileViewport) {
    return {
      isKeyboardOpen: false,
      visualViewportTop: Math.round(visualViewportOffsetTop),
      visualViewportHeight: Math.round(visualViewportHeight),
      visualBottomPx,
    };
  }

  // 1. Visual-viewport shrink relative to layout viewport (iOS Safari / resizes-visual)
  const visualVsLayoutDelta = layoutInnerHeight - visualViewportHeight;
  // 2. Full viewport shrink relative to pre-keyboard baseline (Android resizes-content / Brave / Capacitor KeyboardResize.Body)
  const baselineDelta = baselineHeight - visualViewportHeight;

  const shrunkForKeyboard =
    visualVsLayoutDelta >= KEYBOARD_HEIGHT_THRESHOLD_PX ||
    (isEditableFocused && baselineDelta >= KEYBOARD_HEIGHT_THRESHOLD_PX);

  return {
    isKeyboardOpen: shrunkForKeyboard,
    visualViewportTop: Math.round(visualViewportOffsetTop),
    visualViewportHeight: Math.round(visualViewportHeight),
    visualBottomPx,
  };
}

function detectMobileCapability(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const touchPoints =
    typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
  return coarse || touchPoints || window.innerWidth <= 768;
}

export function useMobileKeyboardViewport(): MobileKeyboardViewportState {
  const baselineHeightRef = useRef<number>(0);
  const lastWidthRef = useRef<number>(0);

  const [state, setState] = useState<MobileKeyboardViewportState>(() => ({
    isKeyboardOpen: false,
    visualViewportTop: 0,
    visualViewportHeight: typeof window !== 'undefined' ? window.innerHeight : 0,
    visualBottomPx: typeof window !== 'undefined' ? window.innerHeight : 0,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const vv = window.visualViewport;
    let rafId: number | null = null;
    let blurTimer: number | null = null;

    const measure = () => {
      const currentWidth = window.innerWidth;
      const layoutH = window.innerHeight;
      const vvHeight = vv ? vv.height : layoutH;
      const vvTop = vv ? vv.offsetTop : 0;
      const editableFocused = isEditableElement(document.activeElement);

      // Reset baseline on initial run or orientation/width change (> 80px width shift)
      if (
        baselineHeightRef.current === 0 ||
        Math.abs(currentWidth - lastWidthRef.current) > 80
      ) {
        baselineHeightRef.current = Math.max(layoutH, vvHeight);
        lastWidthRef.current = currentWidth;
      } else if (!editableFocused) {
        // Keep baseline fresh when no text input is focused (accounts for browser URL/bottom toolbar changes)
        baselineHeightRef.current = Math.max(layoutH, vvHeight);
      } else if (vvHeight > baselineHeightRef.current) {
        baselineHeightRef.current = vvHeight;
      }

      const next = computeMobileKeyboardState({
        isMobileViewport: detectMobileCapability(),
        isEditableFocused: editableFocused,
        baselineHeight: baselineHeightRef.current,
        layoutInnerHeight: layoutH,
        visualViewportHeight: vvHeight,
        visualViewportOffsetTop: vvTop,
      });

      setState((prev) => {
        if (
          prev.isKeyboardOpen === next.isKeyboardOpen &&
          prev.visualViewportTop === next.visualViewportTop &&
          prev.visualViewportHeight === next.visualViewportHeight &&
          prev.visualBottomPx === next.visualBottomPx
        ) {
          return prev;
        }
        return next;
      });
    };

    const scheduleMeasure = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };

    const handleFocusOut = () => {
      scheduleMeasure();
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      blurTimer = window.setTimeout(measure, 120);
    };

    measure();

    vv?.addEventListener('resize', scheduleMeasure);
    vv?.addEventListener('scroll', scheduleMeasure);
    window.addEventListener('resize', scheduleMeasure);
    document.addEventListener('focusin', scheduleMeasure);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      vv?.removeEventListener('resize', scheduleMeasure);
      vv?.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
      document.removeEventListener('focusin', scheduleMeasure);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  return state;
}
