import { useEffect } from 'preact/hooks';

export function usePullRefresh(refresh: () => void, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const start = (event: TouchEvent) => {
      const target = event.target;
      if (event.touches.length !== 1 || window.scrollY > 0 || !(target instanceof Element)) {
        tracking = false;
        return;
      }
      if (target.closest('textarea, input, select, [contenteditable="true"], [data-scrollable]')) {
        tracking = false;
        return;
      }
      for (let element: Element | null = target; element && element !== document.body && element !== document.documentElement; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight) {
          tracking = false;
          return;
        }
      }
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      tracking = true;
    };
    const move = (event: TouchEvent) => {
      if (event.touches.length !== 1 || (event.touches[0].clientY - startY) <= 0 ||
          Math.abs(event.touches[0].clientX - startX) > (event.touches[0].clientY - startY)) tracking = false;
    };
    const end = (event: TouchEvent) => {
      if (!tracking || event.changedTouches.length !== 1) {
        tracking = false;
        return;
      }
      const touch = event.changedTouches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (window.scrollY === 0 && dy > 72 && dy > Math.abs(dx) * 1.3) refresh();
      tracking = false;
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: true });
    const cancel = () => { tracking = false; };
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', cancel);
    };
  }, [refresh, enabled]);
}
