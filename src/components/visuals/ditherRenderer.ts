import type { RGB } from "../../lib/colors";
import { FRAGMENT_SHADER, VERTEX_SHADER } from "./ditherShader";

export type DitherShape = "padlock" | "servers";
export type Palette = { ink: RGB; paper: RGB; accent: RGB };
export type DitherFrame = {
  time: number;
  yaw: number;
  pitch: number;
  open: number;
  roll: number;
  engage: number;
};

/** Messages from the page to dither.worker.ts; the worker answers "ready" or "failed" after "init". */
export type DitherRequest =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      shape: DitherShape;
      palette: Palette;
    }
  | { type: "resize"; cols: number; rows: number }
  | { type: "draw"; frame: DitherFrame };

export const CONTEXT_OPTIONS: WebGLContextAttributes = {
  alpha: true,
  antialias: false,
  powerPreference: "low-power",
};

export type PendingProgram = {
  program: WebGLProgram;
  shaders: [WebGLShader, WebGLShader];
};

/** Starts compiling and linking; asking for the result right away would block until it is done. */
export function startProgram(gl: WebGLRenderingContext): PendingProgram | null {
  const program = gl.createProgram();
  const vertex = gl.createShader(gl.VERTEX_SHADER);
  const fragment = gl.createShader(gl.FRAGMENT_SHADER);
  if (!program || !vertex || !fragment) return null;
  gl.shaderSource(vertex, VERTEX_SHADER);
  gl.shaderSource(fragment, FRAGMENT_SHADER);
  gl.compileShader(vertex);
  gl.compileShader(fragment);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  return { program, shaders: [vertex, fragment] };
}

export function discardProgram(
  gl: WebGLRenderingContext,
  { program, shaders }: PendingProgram,
) {
  for (const shader of shaders) gl.deleteShader(shader);
  gl.deleteProgram(program);
}

export function finishProgram(
  gl: WebGLRenderingContext,
  pending: PendingProgram,
) {
  const { program, shaders } = pending;
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
    for (const shader of shaders) gl.deleteShader(shader);
    return program;
  }
  for (const shader of shaders) {
    const log = gl.getShaderInfoLog(shader);
    if (log) console.error(log);
  }
  console.error(gl.getProgramInfoLog(program));
  discardProgram(gl, pending);
  return null;
}

/** Binds the full-screen triangle and the static uniforms of a linked program. */
export function createRenderer(
  gl: WebGLRenderingContext,
  program: WebGLProgram,
  shape: DitherShape,
  palette: Palette,
) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.useProgram(program);
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const location = (name: string) => gl.getUniformLocation(program, name);
  const setColor = (name: string, [r, g, b]: RGB) =>
    gl.uniform3f(location(name), r / 255, g / 255, b / 255);
  const uRes = location("uRes");
  const uTime = location("uTime");
  const uMouse = location("uMouse");
  const uOpen = location("uOpen");
  const uRoll = location("uRoll");
  const uEngage = location("uEngage");
  gl.uniform1f(location("uShape"), shape === "padlock" ? 0 : 1);
  setColor("uInk", palette.ink);
  setColor("uPaper", palette.paper);
  setColor("uAccent", palette.accent);
  gl.clearColor(0, 0, 0, 0);

  return {
    resize: (cols: number, rows: number) => {
      gl.canvas.width = cols;
      gl.canvas.height = rows;
      gl.viewport(0, 0, cols, rows);
      gl.uniform2f(uRes, cols, rows);
    },
    draw: (frame: DitherFrame) => {
      gl.uniform1f(uTime, frame.time);
      gl.uniform2f(uMouse, frame.yaw, -frame.pitch);
      gl.uniform1f(uOpen, frame.open);
      gl.uniform1f(uRoll, frame.roll);
      gl.uniform1f(uEngage, frame.engage);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy: () => {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

export type DitherRenderer = ReturnType<typeof createRenderer>;
