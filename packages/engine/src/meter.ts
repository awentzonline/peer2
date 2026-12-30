import type * as THREE from 'three';

/** How much time to sum up at once: long enough to read it out. */
const WINDOW_MS = 3000;
/** Of the extension EXT_disjoint_timer_query_webgl2, which only some browsers have. */
const TIME_ELAPSED = 0x88bf;
const GPU_DISJOINT = 0x8fbb;

/** Where the time of a frame goes, to find out from afar why a computer is slow. */
export class Meter {
  /** A few lines for people to read, renewed every few seconds. */
  report = 'Measuring…';
  readonly #renderer: THREE.WebGLRenderer;
  readonly #gl: WebGL2RenderingContext;
  readonly #hasTimer: boolean;
  readonly #name: string;
  readonly #queries: WebGLQuery[] = [];
  #times = emptyTimes();
  #elapsed = 0;
  #blocked = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.#renderer = renderer;
    this.#gl = renderer.getContext() as WebGL2RenderingContext;
    this.#hasTimer = this.#gl.getExtension('EXT_disjoint_timer_query_webgl2') !== null;
    const info = this.#gl.getExtension('WEBGL_debug_renderer_info');
    this.#name = String(this.#gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? this.#gl.RENDERER));
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      new PerformanceObserver((list) => {
        for (const { duration } of list.getEntries()) this.#blocked += duration;
      }).observe({ type: 'longtask' });
    }
  }

  /** Call for every frame, with the time since the last one. */
  frame(ms: number, update: () => void, render: () => void): void {
    const start = performance.now();
    update();
    const updated = performance.now();
    this.#timeOnGpu(render);
    this.#times.frame.push(ms);
    this.#times.update.push(updated - start);
    this.#times.render.push(performance.now() - updated);
    this.#elapsed += ms;
    if (this.#elapsed >= WINDOW_MS) this.#sumUp();
  }

  #timeOnGpu(render: () => void): void {
    const gl = this.#gl;
    const query = this.#hasTimer ? gl.createQuery() : null;
    if (query) gl.beginQuery(TIME_ELAPSED, query);
    render();
    if (!query) return;
    gl.endQuery(TIME_ELAPSED);
    this.#queries.push(query);
    // Results come some frames later. They are worthless when the GPU did something else meanwhile.
    const disjoint = gl.getParameter(GPU_DISJOINT);
    for (let first = this.#queries[0]; first; first = this.#queries[0]) {
      if (!gl.getQueryParameter(first, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) this.#times.gpu.push(gl.getQueryParameter(first, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(first);
      this.#queries.shift();
    }
  }

  #sumUp(): void {
    const { frame, update, render, gpu } = this.#times;
    const { info, domElement } = this.#renderer;
    const { calls, triangles } = info.render;
    this.report = [
      this.#name,
      `${domElement.width} x ${domElement.height} pixels, ratio ${devicePixelRatio}`,
      `${((frame.length / this.#elapsed) * 1000).toFixed(0)} frames per second`,
      `frame   ${describe(frame)}`,
      `game    ${describe(update)}`,
      `drawing ${describe(render)}`,
      `GPU     ${describe(gpu)}`,
      `blocked ${((this.#blocked / this.#elapsed) * 100).toFixed(0)}% of the time`,
      `${calls} calls, ${(triangles / 1e6).toFixed(2)} million triangles`,
    ].join('\n');
    this.#times = emptyTimes();
    this.#elapsed = this.#blocked = 0;
  }
}

const emptyTimes = (): Record<'frame' | 'update' | 'render' | 'gpu', number[]> => ({
  ...{ frame: [], update: [], render: [], gpu: [] },
});

/** The usual and the worst of some times. */
export function describe(times: number[]): string {
  const sorted = times.toSorted((a, b) => a - b);
  const [usual, worst] = [sorted[sorted.length >> 1], sorted.at(-1)];
  if (usual === undefined || worst === undefined) return 'unknown';
  return `${usual.toFixed(1)} ms, worst ${worst.toFixed(0)} ms`;
}
