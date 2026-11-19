import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { whenReached } from "../../lib/inView";

type Props = {
  children: ReactNode;
  className?: string;
  delay?: number;
  y?: number;
};

/** Fades and lifts its content in once it scrolls into view ([data-reveal] in global.css). */
export default function Reveal({
  children,
  className,
  delay = 0,
  y = 32,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return whenReached(element, 0.9, () => {
      element.dataset.reveal = "in";
    });
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      data-reveal=""
      style={
        {
          "--reveal-y": `${y}px`,
          "--reveal-delay": `${delay}s`,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
