import { Fragment, useEffect, useRef, type CSSProperties } from "react";
import { whenReached } from "../../lib/inView";
import { useMagnify, type MagnifyOptions } from "../../lib/magnify";
import styles from "./SplitText.module.css";

// Must match the rise animation in SplitText.module.css.
const RISE_MS = 1050;
const STAGGER_MS = 16;

type Props = {
  text: string | readonly string[];
  as?: "h1" | "h2" | "h3" | "p";
  id?: string;
  className?: string;
  /** Hold the reveal until this becomes true (used while the boot screen is up). */
  play?: boolean;
  /** Reveal when scrolled into view; otherwise reveal immediately. */
  scroll?: boolean;
  delay?: number;
  /** Letters swell toward the cursor; pass false to turn it off. */
  magnify?: boolean | MagnifyOptions;
};

export default function SplitText({
  text,
  as: Tag = "h2",
  id,
  className,
  play = true,
  scroll = true,
  delay = 0,
  magnify = true,
}: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const lines = typeof text === "string" ? [text] : text;
  useMagnify(
    ref,
    typeof magnify === "object" ? magnify : undefined,
    magnify !== false,
    lines.join("\n"),
  );

  const split: { chars: string[]; start: number }[][] = [];
  let charCount = 0;
  for (const line of lines) {
    const words = [];
    for (const word of line.split(" ")) {
      const chars = Array.from(word);
      words.push({ chars, start: charCount });
      charCount += chars.length;
    }
    split.push(words);
  }

  // Letters rise with a CSS animation, so nothing is measured per letter in JavaScript.
  useEffect(() => {
    const visual = ref.current;
    if (!play || !visual) return;
    let timer = 0;
    const reveal = () => {
      visual.dataset.split = "in";
      timer = window.setTimeout(
        // Words only clip while letters slide in; afterwards swollen letters must not be cut off.
        () => visual.setAttribute("data-revealed", ""),
        delay * 1000 + RISE_MS + STAGGER_MS * Math.max(0, charCount - 1),
      );
    };
    if (!scroll) {
      reveal();
      return () => window.clearTimeout(timer);
    }
    const stop = whenReached(visual, 0.88, reveal);
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [play, scroll, delay, charCount]);

  return (
    <Tag id={id} className={className}>
      <span className="sr-only">{lines.join(" ")}</span>
      <span
        ref={ref}
        className={styles.visual}
        data-magnify={magnify === false ? undefined : ""}
        data-split="pending"
        style={{ "--split-delay": `${delay}s` } as CSSProperties}
        aria-hidden="true"
      >
        {split.map((words, lineIndex) => (
          <span key={lineIndex} className={styles.line}>
            {words.map(({ chars, start }, wordIndex) => (
              <Fragment key={wordIndex}>
                {wordIndex > 0 ? " " : null}
                <span className={styles.word}>
                  {chars.map((char, charIndex) => (
                    <span
                      key={charIndex}
                      className={styles.char}
                      data-char=""
                      style={{ "--i": start + charIndex } as CSSProperties}
                    >
                      <span data-glyph="">{char}</span>
                    </span>
                  ))}
                </span>
              </Fragment>
            ))}
          </span>
        ))}
      </span>
    </Tag>
  );
}
