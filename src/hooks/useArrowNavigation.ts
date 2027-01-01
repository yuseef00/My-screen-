import { useEffect } from 'react';
import { computeNextFocusIndex, type ArrowDirection } from '../utils/catalogLogic';
import { normalizeRemoteAction, type RemoteAction } from '../utils/tvPlatform';

interface Options {
  enabled: boolean;
  onBack?: () => void;
  onMediaAction?: (action: RemoteAction) => boolean | void;
  scopeSelector?: string;
}

const ACTION_TO_ARROW: Partial<Record<RemoteAction, ArrowDirection>> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
};

export function useArrowNavigation({ enabled, onBack, onMediaAction, scopeSelector }: Options): void {
  useEffect(() => {
    const root = document.documentElement;

    const handlePointerMove = () => {
      if (root.dataset.inputMode !== 'pointer') {
        root.dataset.inputMode = 'pointer';
      }
    };

    const handleCursorStateChange = (event: Event) => {
      const detail = (event as CustomEvent<{ visibility?: boolean }>).detail;
      root.dataset.inputMode = detail?.visibility === false ? 'remote' : 'pointer';
    };

    window.addEventListener('mousemove', handlePointerMove, { passive: true });
    document.addEventListener('cursorStateChange', handleCursorStateChange);

    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      document.removeEventListener('cursorStateChange', handleCursorStateChange);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const tag = target?.tagName?.toLowerCase();
      const inputType = target?.getAttribute('type')?.toLowerCase() || '';
      const isRangeInput = tag === 'input' && inputType === 'range';
      const isTypingText =
        (tag === 'input' && !isRangeInput && inputType !== 'button' && inputType !== 'submit') ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);

      const action = normalizeRemoteAction(event, isTypingText);
      if (!action) return;

      document.documentElement.dataset.inputMode = 'remote';

      if (action === 'back') {
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
          return;
        }
        if (onBack) {
          event.preventDefault();
          onBack();
        }
        return;
      }

      if (
        action === 'play_pause' ||
        action === 'play' ||
        action === 'pause' ||
        action === 'stop' ||
        action === 'rewind' ||
        action === 'fast_forward' ||
        action === 'channel_up' ||
        action === 'channel_down'
      ) {
        if (onMediaAction && onMediaAction(action) !== false) {
          event.preventDefault();
        }
        return;
      }

      // Trigger click on hardware D-Pad center/select keys that browsers don't synthesize as click
      if (action === 'select') {
        const isNativeClickKey =
          event.key === 'Enter' || event.key === 'NumpadEnter' || event.key === ' ';
        if (
          !isTypingText &&
          !isNativeClickKey &&
          target &&
          target !== document.body &&
          typeof target.click === 'function'
        ) {
          event.preventDefault();
          target.click();
          return;
        }
        if (!target || target === document.body) {
          const initialBtn = document.querySelector<HTMLElement>(
            '[role="dialog"][aria-modal="true"] .tv-focus, main .tv-focus, button.tv-focus'
          );
          if (initialBtn) {
            event.preventDefault();
            initialBtn.focus({ preventScroll: false });
          }
        }
        return;
      }

      const direction = ACTION_TO_ARROW[action];
      if (!direction) return;

      // Preserve horizontal scrubbing inside sliders, and text cursor movement inside inputs
      if (isRangeInput && (direction === 'ArrowLeft' || direction === 'ArrowRight')) {
        return;
      }
      if (isTypingText && direction !== 'ArrowDown' && direction !== 'ArrowUp') {
        return;
      }

      const activeDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
      const customScope = scopeSelector ? document.querySelector<HTMLElement>(scopeSelector) : null;
      const scopeRoot: ParentNode = activeDialog || customScope || document;

      const nodes = Array.from(
        scopeRoot.querySelectorAll<HTMLElement>(
          'button:not([disabled]):not([data-nav-skip="true"]), a[href]:not([data-nav-skip="true"]), input:not([disabled]):not([type="hidden"]):not([data-nav-skip="true"]), select:not([disabled]):not([data-nav-skip="true"]), [tabindex]:not([tabindex="-1"]):not([disabled]):not([data-nav-skip="true"])'
        )
      ).filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && el.offsetParent !== null;
      });

      if (nodes.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      const currentIndex = active ? nodes.indexOf(active) : -1;

      if (currentIndex === -1) {
        event.preventDefault();
        const preferredNode =
          (!activeDialog
            ? nodes.find((el) => Boolean(el.closest('main')))
            : null) || nodes[0];
        preferredNode.focus({ preventScroll: false });
        preferredNode.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        return;
      }

      const rects = nodes.map((el) => el.getBoundingClientRect());
      const nextIndex = computeNextFocusIndex(currentIndex, rects, direction);

      if (nextIndex >= 0 && nextIndex !== currentIndex) {
        event.preventDefault();
        nodes[nextIndex].focus({ preventScroll: false });
        nodes[nextIndex].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, onBack, onMediaAction, scopeSelector]);
}
