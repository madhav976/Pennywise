import { App } from '@capacitor/app';
import { Keyboard } from '@capacitor/keyboard';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { PluginListenerHandle } from '@capacitor/core';
import { isCapacitorNative } from '@/lib/api-client';
import type { NavTab } from '@/context/pennywise-context';

export const PENNYWISE_LIGHT_STATUS_BAR_COLOR = '#F5F7F3';
export const PENNYWISE_DARK_STATUS_BAR_COLOR = '#191B19';

interface ModalStackEntry {
  id: string;
  onClose: () => void;
}

/**
 * LIFO stack of currently open modals, bottom sheets, and full-screen overlays.
 * Ensures that pressing the Android hardware back button (or Escape key)
 * closes ONLY the top-most open modal/sheet when multiple layers are open.
 */
const openModalStack: ModalStackEntry[] = [];

/**
 * Registers an open modal or bottom sheet close handler at the top of the LIFO stack.
 * Returns an unregister cleanup function to be called when the modal closes or unmounts.
 */
export function registerModalCloseHandler(id: string, onClose: () => void): () => void {
  const existingIndex = openModalStack.findIndex((entry) => entry.id === id);
  if (existingIndex !== -1) {
    openModalStack.splice(existingIndex, 1);
  }
  openModalStack.push({ id, onClose });

  return () => {
    const idx = openModalStack.findIndex((entry) => entry.id === id);
    if (idx !== -1) {
      openModalStack.splice(idx, 1);
    }
  };
}

/**
 * Updates the `onClose` callback reference for an already-registered modal without
 * changing its position in the LIFO stack.
 */
export function updateModalCloseHandler(id: string, onClose: () => void): void {
  const entry = openModalStack.find((item) => item.id === id);
  if (entry) {
    entry.onClose = onClose;
  }
}

/**
 * Returns true if the given modal ID is currently at the top of the open modal stack.
 */
export function isTopModal(id: string): boolean {
  if (openModalStack.length === 0) return false;
  return openModalStack[openModalStack.length - 1].id === id;
}

/**
 * Returns the number of currently open modals/sheets in the stack.
 */
export function getOpenModalCount(): number {
  return openModalStack.length;
}

/**
 * Pops and invokes the top-most open modal's close handler.
 * Returns true if a modal was open and closed; false if no modal was open.
 */
export function closeTopModal(): boolean {
  if (openModalStack.length === 0) {
    return false;
  }
  const topEntry = openModalStack[openModalStack.length - 1];
  topEntry.onClose();
  return true;
}

/**
 * Clears the modal stack (used for isolated unit tests).
 */
export function clearModalStackForTests(): void {
  openModalStack.length = 0;
}

export type AndroidBackActionResult =
  | 'closed_modal'
  | 'closed_add_sheet'
  | 'returned_home'
  | 'navigated_back'
  | 'minimized_app';

export interface AndroidBackState {
  isAddExpenseSheetOpen: boolean;
  activeTab: NavTab;
  pathname?: string;
  canGoBack?: boolean;
}

export interface AndroidBackCallbacks {
  closeAddFlow: () => void;
  setActiveTab: (tab: NavTab) => void;
  onNavigateBack?: () => void;
  minimizeApp: () => void | Promise<void>;
}

/**
 * Executes the Pennywise Android hardware back-button priority order:
 * 1. If any modal, overlay, or bottom sheet is open in the LIFO stack, close only the top-most one.
 * 2. If the Add/Expense sheet is open, close it.
 * 3. If another tab is active, return to the Home tab.
 * 4. If on a secondary auth route (/signup, /forgot-password, /reset-password) and canGoBack, navigate back.
 * 5. If already on the Home tab with no modal open, allow normal Android minimize/exit behaviour.
 */
export function handleAndroidBackPress(
  state: AndroidBackState,
  callbacks: AndroidBackCallbacks
): AndroidBackActionResult {
  // Priority 1: Close the top-most open modal or bottom sheet
  if (closeTopModal()) {
    return 'closed_modal';
  }

  // Priority 2: Close the Add/Expense sheet if open
  if (state.isAddExpenseSheetOpen) {
    callbacks.closeAddFlow();
    return 'closed_add_sheet';
  }

  // Priority 3: If another tab is active, return to the Home tab
  if (state.activeTab !== 'home') {
    callbacks.setActiveTab('home');
    return 'returned_home';
  }

  // Priority 4: Secondary auth routes can navigate back to /login
  const isSecondaryAuthRoute =
    state.pathname === '/signup' ||
    state.pathname === '/verify-email' ||
    state.pathname === '/forgot-password' ||
    state.pathname === '/reset-password';

  if (isSecondaryAuthRoute && state.canGoBack && callbacks.onNavigateBack) {
    callbacks.onNavigateBack();
    return 'navigated_back';
  }

  // Priority 5: Already on Home tab with no modal open -> normal Android minimize behaviour
  void callbacks.minimizeApp();
  return 'minimized_app';
}

/**
 * Registers the Capacitor Android hardware `backButton` listener with safe async cleanup
 * and duplicate-listener prevention. No-ops on standard web browsers so browser history
 * (`popstate`) remains untouched.
 */
export function registerAndroidBackButtonListener(
  getState: () => Omit<AndroidBackState, 'canGoBack'>,
  callbacks: Omit<AndroidBackCallbacks, 'minimizeApp'>
): () => void {
  if (!isCapacitorNative()) {
    return () => {};
  }

  let disposed = false;
  let listenerHandle: PluginListenerHandle | null = null;

  App.addListener('backButton', ({ canGoBack }) => {
    if (disposed) return;
    const currentState = getState();
    handleAndroidBackPress(
      {
        ...currentState,
        canGoBack,
      },
      {
        ...callbacks,
        minimizeApp: () => App.minimizeApp(),
      }
    );
  })
    .then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        listenerHandle = handle;
      }
    })
    .catch(() => {
      // Ignore if App plugin is unavailable in non-native environment
    });

  return () => {
    disposed = true;
    if (listenerHandle) {
      void listenerHandle.remove();
      listenerHandle = null;
    }
  };
}

/**
 * Configures the Android system status bar to match Pennywise's light-sage palette (#F5F7F3)
 * with dark readable status-bar icons (`Style.Light`), or dark surface (#191B19) with light icons.
 */
export async function configureNativeStatusBar(
  theme: 'light' | 'dark' = 'light'
): Promise<void> {
  if (!isCapacitorNative()) return;

  const isDark = theme === 'dark';
  const backgroundColor = isDark
    ? PENNYWISE_DARK_STATUS_BAR_COLOR
    : PENNYWISE_LIGHT_STATUS_BAR_COLOR;
  // In @capacitor/status-bar: Style.Light = dark text for light backgrounds; Style.Dark = light text for dark backgrounds
  const iconStyle = isDark ? Style.Dark : Style.Light;

  try {
    await StatusBar.setStyle({ style: iconStyle });
  } catch {
    // Ignore status bar style errors on unsupported platforms
  }

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: backgroundColor });
  } catch {
    // On Android 15+ edge-to-edge mode, background/overlay calls may be ignored by OS; CSS safe-area insets handle spacing
  }
}

/**
 * Scroll helper that keeps focused form inputs visible above the soft keyboard
 * inside scrollable bottom sheets and authentication forms.
 */
function scrollFocusedInputIntoView(): void {
  if (typeof document === 'undefined') return;
  const activeEl = document.activeElement;
  if (
    activeEl instanceof HTMLInputElement ||
    activeEl instanceof HTMLTextAreaElement ||
    activeEl instanceof HTMLSelectElement
  ) {
    const inputType =
      activeEl instanceof HTMLInputElement ? activeEl.type : 'text';
    if (
      inputType === 'hidden' ||
      inputType === 'file' ||
      inputType === 'checkbox' ||
      inputType === 'radio'
    ) {
      return;
    }
    try {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      // Fallback if smooth scrollIntoView is unsupported
      activeEl.scrollIntoView();
    }
  }
}

/**
 * Registers `@capacitor/keyboard` listeners on Android to update `--pw-keyboard-inset`
 * and smoothly scroll focused inputs into view without breaking bottom-sheet positioning.
 */
export function registerNativeKeyboardListeners(): () => void {
  if (!isCapacitorNative() || typeof window === 'undefined') {
    return () => {};
  }

  let disposed = false;
  const handles: PluginListenerHandle[] = [];
  let focusTimeoutId: ReturnType<typeof setTimeout> | null = null;

  const addSafeListener = (promise: Promise<PluginListenerHandle>) => {
    promise
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          handles.push(handle);
        }
      })
      .catch(() => {});
  };

  addSafeListener(
    Keyboard.addListener('keyboardWillShow', (info) => {
      if (disposed) return;
      const height = Math.max(0, info?.keyboardHeight || 0);
      document.documentElement.style.setProperty(
        '--pw-keyboard-inset',
        `${height}px`
      );
      document.documentElement.dataset.keyboardOpen = 'true';
    })
  );

  addSafeListener(
    Keyboard.addListener('keyboardDidShow', (info) => {
      if (disposed) return;
      const height = Math.max(0, info?.keyboardHeight || 0);
      document.documentElement.style.setProperty(
        '--pw-keyboard-inset',
        `${height}px`
      );
      document.documentElement.dataset.keyboardOpen = 'true';
      if (focusTimeoutId) clearTimeout(focusTimeoutId);
      focusTimeoutId = setTimeout(() => {
        scrollFocusedInputIntoView();
      }, 60);
    })
  );

  const resetKeyboardInset = () => {
    if (disposed) return;
    document.documentElement.style.setProperty('--pw-keyboard-inset', '0px');
    delete document.documentElement.dataset.keyboardOpen;
  };

  addSafeListener(Keyboard.addListener('keyboardWillHide', resetKeyboardInset));
  addSafeListener(Keyboard.addListener('keyboardDidHide', resetKeyboardInset));

  const handleFocusIn = (e: FocusEvent) => {
    if (disposed) return;
    const target = e.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      if (focusTimeoutId) clearTimeout(focusTimeoutId);
      focusTimeoutId = setTimeout(() => {
        if (document.documentElement.dataset.keyboardOpen === 'true') {
          scrollFocusedInputIntoView();
        }
      }, 120);
    }
  };

  window.addEventListener('focusin', handleFocusIn, { passive: true });

  return () => {
    disposed = true;
    if (focusTimeoutId) clearTimeout(focusTimeoutId);
    window.removeEventListener('focusin', handleFocusIn);
    document.documentElement.style.setProperty('--pw-keyboard-inset', '0px');
    delete document.documentElement.dataset.keyboardOpen;
    for (const handle of handles) {
      void handle.remove();
    }
  };
}

let splashHidden = false;

/**
 * Hides the native Capacitor SplashScreen once the Pennywise frontend is initialized.
 * Safe and idempotent: never throws or hangs if called multiple times or on web.
 */
export async function hideNativeSplashScreen(): Promise<void> {
  if (!isCapacitorNative() || splashHidden) {
    return;
  }
  splashHidden = true;
  try {
    await SplashScreen.hide({ fadeOutDuration: 200 });
  } catch {
    // Ignore errors so startup never fails if splash screen was already hidden
  }
}
