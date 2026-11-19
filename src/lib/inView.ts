type Watch = {
  observer: IntersectionObserver;
  callbacks: Map<Element, () => void>;
};

const watches = new Map<number, Watch>();

/**
 * Calls `onReach` once when the top of `element` reaches `line` (a fraction of the viewport
 * height, like ScrollTrigger's `start: "top 88%"`), or right away if it is already past it.
 * Returns a cleanup that cancels the watch.
 */
export function whenReached(
  element: Element,
  line: number,
  onReach: () => void,
) {
  let watch = watches.get(line);
  if (!watch) {
    const callbacks = new Map<Element, () => void>();
    const observer = new IntersectionObserver(
      (records) => {
        for (const record of records) {
          if (!record.isIntersecting) continue;
          observer.unobserve(record.target);
          const callback = callbacks.get(record.target);
          callbacks.delete(record.target);
          callback?.();
        }
      },
      // Huge outer margins keep elements that were scrolled (or jumped) past counted as reached.
      {
        rootMargin: `100000px 100000px ${Math.round((line - 1) * 100)}% 100000px`,
      },
    );
    watch = { observer, callbacks };
    watches.set(line, watch);
  }

  const { observer, callbacks } = watch;
  callbacks.set(element, onReach);
  observer.observe(element);
  return () => {
    callbacks.delete(element);
    observer.unobserve(element);
  };
}
