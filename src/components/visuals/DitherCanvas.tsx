import { useEffect, useRef } from "react";
import { readPalette } from "../../lib/colors";
import { useMode } from "../../lib/flags";
import { useReducedMotion } from "../../lib/media";
import { createSpring, stepSpring } from "../../lib/spring";
import {
  CONTEXT_OPTIONS,
  createRenderer,
  discardProgram,
  finishProgram,
  startProgram,
  type DitherFrame,
  type DitherRequest,
  type DitherShape,
} from "./ditherRenderer";
import styles from "./DitherCanvas.module.css";

type Props = {
  shape: DitherShape;
  /** Size of one dither cell in CSS pixels; the canvas renders one pixel per cell. */
  cell?: number;
  interactive?: boolean;
  className?: string;
};

/** After this long without pointer movement the lock drifts back to its idle sway. */
const IDLE_AFTER_MS = 2600;

const clamp = (value: number, limit: number) =>
  Math.max(-limit, Math.min(limit, value));

/** Where frames are drawn: a worker that owns the canvas, or a WebGL context on this thread. */
type Surface = {
  resize: (cols: number, rows: number) => void;
  draw: (frame: DitherFrame) => void;
};

const workerRendering = () =>
  typeof Worker !== "undefined" &&
  typeof HTMLCanvasElement.prototype.transferControlToOffscreen ===
    "function";

export default function DitherCanvas({
  shape,
  cell = 4,
  interactive = false,
  className,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const mode = useMode();

  useEffect(() => {
    const wrap = wrapRef.current;
    const host = hostRef.current;
    if (!wrap || !host) return;

    // A canvas can hand its drawing to a worker only once, so every run gets a fresh one.
    let canvas: HTMLCanvasElement | undefined;
    const freshCanvas = () => {
      canvas?.remove();
      const element = document.createElement("canvas");
      element.className = styles.canvas;
      host.append(element);
      canvas = element;
      return element;
    };

    const animate = (target: HTMLCanvasElement, surface: Surface) => {
      wrap.dataset.fallback = "false";
      wrap.style.setProperty("--cell", `${cell}px`);

      const pointer = { x: 0, y: 0, movedAt: Number.NEGATIVE_INFINITY };
      const yaw = createSpring();
      const pitch = createSpring();
      const engage = createSpring();
      const open = createSpring();
      let unlocked = false;
      let time = reduced ? 2.4 : 0;
      let last = performance.now();
      let frame = 0;
      let visible = false;

      const draw = () =>
        surface.draw({
          time,
          yaw: yaw.value,
          pitch: pitch.value,
          open: open.value,
          roll: clamp(-yaw.velocity * 0.05, 0.18),
          engage: Math.min(1, Math.max(0, engage.value)),
        });

      const resize = ([entry]: ResizeObserverEntry[]) => {
        // Layout size rather than getBoundingClientRect: the hero parallax scales an ancestor.
        const cols = Math.max(1, Math.floor(entry.contentRect.width / cell));
        const rows = Math.max(1, Math.floor(entry.contentRect.height / cell));
        target.style.width = `${cols * cell}px`;
        target.style.height = `${rows * cell}px`;
        surface.resize(cols, rows);
        draw();
      };

      // Critically damped springs follow the cursor; the shackle spring is softer so it pops open.
      const follow = (now: number, seconds: number) => {
        const rect = wrap.getBoundingClientRect();
        const dx = pointer.x - (rect.left + rect.width / 2);
        const dy = pointer.y - (rect.top + rect.height / 2);
        const engaged = now - pointer.movedAt < IDLE_AFTER_MS;
        const over =
          engaged &&
          Math.abs(dx) < rect.width * 0.3 &&
          Math.abs(dy) < rect.height * 0.38;
        stepSpring(engage, engaged ? 1 : 0, seconds, 12, 7);
        stepSpring(
          yaw,
          engaged ? clamp(dx / (window.innerWidth * 0.5), 1.25) : 0,
          seconds,
          26,
          10.2,
        );
        stepSpring(
          pitch,
          engaged ? clamp(dy / (window.innerHeight * 0.5), 1.25) : 0,
          seconds,
          26,
          10.2,
        );
        stepSpring(open, over ? 1 : 0, seconds, 70, 8.5);
        const opened = open.value > 0.6;
        if (opened !== unlocked) {
          unlocked = opened;
          wrap.dataset.open = String(opened);
        }
      };

      const loop = (now: number) => {
        const seconds = Math.min((now - last) / 1000, 0.1);
        last = now;
        time += seconds;
        if (interactive) follow(now, seconds);
        draw();
        frame = requestAnimationFrame(loop);
      };

      const update = () => {
        cancelAnimationFrame(frame);
        frame = 0;
        if (reduced || !visible || document.hidden) return;
        last = performance.now();
        frame = requestAnimationFrame(loop);
      };

      const onPointerMove = (event: PointerEvent) => {
        if (event.pointerType === "touch") return;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        pointer.movedAt = performance.now();
      };
      const onPointerLeave = () => {
        pointer.movedAt = Number.NEGATIVE_INFINITY;
      };

      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(wrap);
      const intersectionObserver = new IntersectionObserver((entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        update();
      });
      intersectionObserver.observe(wrap);
      document.addEventListener("visibilitychange", update);
      if (interactive && !reduced) {
        window.addEventListener("pointermove", onPointerMove, {
          passive: true,
        });
        document.documentElement.addEventListener(
          "pointerleave",
          onPointerLeave,
        );
      }

      return () => {
        cancelAnimationFrame(frame);
        resizeObserver.disconnect();
        intersectionObserver.disconnect();
        document.removeEventListener("visibilitychange", update);
        window.removeEventListener("pointermove", onPointerMove);
        document.documentElement.removeEventListener(
          "pointerleave",
          onPointerLeave,
        );
        delete wrap.dataset.open;
      };
    };

    let stop: (() => void) | undefined;
    let waiting = 0;
    const fail = () => {
      wrap.dataset.fallback = "true";
    };

    // Fallback for browsers that can't draw WebGL from a worker.
    const startHere = () => {
      const target = freshCanvas();
      const gl = target.getContext("webgl", CONTEXT_OPTIONS);
      const pending = gl ? startProgram(gl) : null;
      if (!gl || !pending) return fail();
      stop = () => discardProgram(gl, pending);
      // With this extension the driver compiles in the background, so poll instead of waiting.
      const parallel = gl.getExtension("KHR_parallel_shader_compile");
      const finish = () => {
        if (
          parallel &&
          !gl.getProgramParameter(
            pending.program,
            parallel.COMPLETION_STATUS_KHR,
          )
        ) {
          waiting = requestAnimationFrame(finish);
          return;
        }
        const program = finishProgram(gl, pending);
        if (!program) {
          stop = undefined;
          return fail();
        }
        const renderer = createRenderer(gl, program, shape, readPalette());
        const halt = animate(target, renderer);
        stop = () => {
          halt();
          renderer.destroy();
        };
      };
      finish();
    };

    // Creating a WebGL context blocks its thread for tens of milliseconds, so a worker does it.
    const startInWorker = () => {
      let worker: Worker;
      try {
        worker = new Worker(new URL("./dither.worker.ts", import.meta.url), {
          type: "module",
        });
      } catch {
        return startHere();
      }
      const target = freshCanvas();
      const send = (request: DitherRequest, transfer: Transferable[] = []) =>
        worker.postMessage(request, transfer);
      let halt: (() => void) | undefined;
      stop = () => {
        halt?.();
        worker.terminate();
      };
      const fallBack = () => {
        stop?.();
        startHere();
      };
      worker.addEventListener("error", fallBack);
      worker.addEventListener("message", (event: MessageEvent<string>) => {
        if (event.data !== "ready") return fallBack();
        halt = animate(target, {
          resize: (cols, rows) => send({ type: "resize", cols, rows }),
          draw: (frame) => send({ type: "draw", frame }),
        });
      });
      const offscreen = target.transferControlToOffscreen();
      send(
        { type: "init", canvas: offscreen, shape, palette: readPalette() },
        [offscreen],
      );
    };

    // Off-screen canvases wait until they are about to scroll into view.
    const nearby = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        nearby.disconnect();
        if (workerRendering()) startInWorker();
        else startHere();
      },
      { rootMargin: "50% 0px" },
    );
    nearby.observe(wrap);

    return () => {
      nearby.disconnect();
      cancelAnimationFrame(waiting);
      stop?.();
      canvas?.remove();
    };
  }, [shape, cell, interactive, reduced, mode]);

  return (
    <div
      ref={wrapRef}
      className={[styles.wrap, className].filter(Boolean).join(" ")}
      aria-hidden="true"
    >
      <div ref={hostRef} />
      {shape === "padlock" && interactive ? (
        <span className={styles.badge}>Access granted</span>
      ) : null}
      <svg
        className={styles.fallback}
        viewBox="0 0 120 140"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        {shape === "padlock" ? (
          <>
            <path d="M34 62V44a26 26 0 0 1 52 0v18" />
            <rect x="18" y="62" width="84" height="66" />
            <circle cx="60" cy="90" r="7" />
            <path d="M60 97v14" />
          </>
        ) : (
          <>
            <rect x="14" y="30" width="92" height="22" />
            <rect x="14" y="60" width="92" height="22" />
            <rect x="14" y="90" width="92" height="22" />
            <path d="M80 41h14M80 71h14M80 101h14" />
          </>
        )}
      </svg>
    </div>
  );
}
