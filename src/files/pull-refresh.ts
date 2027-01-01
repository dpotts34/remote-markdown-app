import { useEffect, useRef, useState } from 'preact/hooks';

const RELEASE_DISTANCE = 72;
// Movement too small to tell which way the finger is going.
const WOBBLE = 10;

export function usePullRefresh(refresh: () => void, enabled: boolean): string {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const [distance, setDistance] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const reset = () => {
      tracking = false;
      setDistance(0);
    };
    const start = (event: TouchEvent) => {
      const target = event.target;
      if (event.touches.length !== 1 || window.scrollY > 0 || !(target instanceof Element)) {
        reset();
        return;
      }
      if (target.closest('textarea, input, select, [contenteditable="true"], [data-scrollable]')) {
        reset();
        return;
      }
      for (let element: Element | null = target; element && element !== document.body && element !== document.documentElement; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight) {
          reset();
          return;
        }
      }
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      tracking = true;
      setDistance(0);
    };
    const move = (event: TouchEvent) => {
      if (!tracking) return;
      if (event.touches.length !== 1) {
        reset();
        return;
      }
      const touch = event.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (Math.hypot(dx, dy) < WOBBLE) return;
      if (dy <= 0 || Math.abs(dx) > dy) {
        reset();
        return;
      }
      setDistance(Math.min(dy, RELEASE_DISTANCE));
    };
    const end = (event: TouchEvent) => {
      if (!tracking || event.changedTouches.length !== 1) {
        reset();
        return;
      }
      const touch = event.changedTouches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      // iOS scrolls past the top during a pull, which makes scrollY negative.
      if (window.scrollY <= 0 && dy >= RELEASE_DISTANCE && dy > Math.abs(dx) * 1.3) refreshRef.current();
      reset();
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: true });
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', reset, { passive: true });
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', reset);
      setDistance(0);
    };
  }, [enabled]);

  if (distance === 0) return '';
  return distance >= RELEASE_DISTANCE ? 'Release to refresh' : 'Pull to refresh';
}
