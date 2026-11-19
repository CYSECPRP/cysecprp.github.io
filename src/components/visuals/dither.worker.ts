import {
  CONTEXT_OPTIONS,
  createRenderer,
  finishProgram,
  startProgram,
  type DitherRenderer,
  type DitherRequest,
} from "./ditherRenderer";

// Creating the WebGL context and compiling the shader block whichever thread does them, so they happen here.
let renderer: DitherRenderer | undefined;

addEventListener("message", (event: MessageEvent<DitherRequest>) => {
  const request = event.data;
  if (request.type === "init") {
    const gl = request.canvas.getContext("webgl", CONTEXT_OPTIONS);
    const pending = gl ? startProgram(gl) : null;
    const program = gl && pending ? finishProgram(gl, pending) : null;
    if (!gl || !program) {
      postMessage("failed");
      return;
    }
    renderer = createRenderer(gl, program, request.shape, request.palette);
    postMessage("ready");
  } else if (request.type === "resize") {
    renderer?.resize(request.cols, request.rows);
  } else {
    renderer?.draw(request.frame);
  }
});
