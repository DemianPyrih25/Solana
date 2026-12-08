/**
 * One WebGL context for every shader on the page.
 *
 * Browsers cap live WebGL contexts (~16 in Chrome; older ones are dropped), and the mockup puts
 * 20+ grain fills on a single screen (hero, step visuals, tug bars, avatars, skeletons…). So no
 * <ShaderCanvas> owns a context: each registers a plain 2D canvas here, and one shared, detached
 * WebGL canvas renders every visible instance in turn and copies the pixels across with
 * drawImage. Programs are compiled once per shader file.
 *
 * Scheduling: one requestAnimationFrame loop, throttled per instance (default 30 fps — the grain
 * fields drift slowly), only for instances that are on screen in a visible tab. Instances that do
 * not animate (reduced motion, `paused`) are drawn once, and again when their size or uniforms
 * change. Lost contexts are rebuilt on restore.
 */
import { parseUniforms, toFloats, type UniformSpec, type UniformValue } from "./glsl";

const VERTEX = "attribute vec2 a_pos;void main(){gl_Position=vec4(a_pos,0.0,1.0);}";
/** Largest side the shared drawing buffer may grow to (device px). */
const MAX_SIDE = 4096;

export interface PoolInstance {
  readonly canvas: HTMLCanvasElement;
  src: string;
  uniforms: Readonly<Record<string, UniformValue>> | undefined;
  /** Seconds added to the clock (the still frame's time when not animating). */
  stillTime: number;
  animate: boolean;
  maxDpr: number;
  fps: number;
  /** Called after the first successful frame, and with `false` when WebGL is unavailable. */
  onStatus: (ok: boolean) => void;
}

interface Slot extends PoolInstance {
  ctx: CanvasRenderingContext2D | null;
  visible: boolean;
  dirty: boolean;
  started: number;
  lastDraw: number;
  lastT: number;
  drawn: boolean;
}

interface Program {
  program: WebGLProgram;
  specs: UniformSpec[];
  locations: Map<string, WebGLUniformLocation>;
}

const sourceCache = new Map<string, Promise<string>>();
function loadSource(src: string): Promise<string> {
  let p = sourceCache.get(src);
  if (!p) {
    p = fetch(src).then((r) => {
      if (!r.ok) throw new Error(`Shader ${src}: HTTP ${r.status}`);
      return r.text();
    });
    p.catch(() => sourceCache.delete(src));
    sourceCache.set(src, p);
  }
  return p;
}

function setUniform(gl: WebGLRenderingContext, loc: WebGLUniformLocation, v: readonly number[]) {
  switch (v.length) {
    case 1:
      gl.uniform1f(loc, v[0] ?? 0);
      break;
    case 2:
      gl.uniform2f(loc, v[0] ?? 0, v[1] ?? 0);
      break;
    case 3:
      gl.uniform3f(loc, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
      break;
    case 4:
      gl.uniform4f(loc, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0);
      break;
  }
}

class ShaderPool {
  private glCanvas: HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private unavailable = false;
  private lost = false;
  private readonly sources = new Map<string, string>();
  private readonly failedSources = new Set<string>();
  private readonly programs = new Map<string, Program>();
  private readonly slots = new Map<HTMLCanvasElement, Slot>();
  private raf = 0;
  private io: IntersectionObserver | null = null;
  private ro: ResizeObserver | null = null;
  private listening = false;

  register(inst: PoolInstance): void {
    const slot: Slot = {
      ...inst,
      ctx: null,
      visible: false,
      dirty: true,
      started: performance.now(),
      lastDraw: 0,
      lastT: inst.stillTime,
      drawn: false,
    };
    this.slots.set(inst.canvas, slot);
    this.ensureObservers();
    this.io?.observe(inst.canvas);
    this.ro?.observe(inst.canvas);
    this.ensureContext();
    if (this.unavailable) {
      inst.onStatus(false);
      return;
    }
    this.load(inst.src);
    this.kick();
  }

  update(canvas: HTMLCanvasElement, patch: Partial<Omit<PoolInstance, "canvas">>): void {
    const slot = this.slots.get(canvas);
    if (!slot) return;
    if (patch.src !== undefined && patch.src !== slot.src) {
      slot.src = patch.src;
      slot.drawn = false;
      this.load(patch.src);
    }
    if (patch.animate !== undefined && patch.animate !== slot.animate) {
      slot.animate = patch.animate;
      // Resume from the frame on screen rather than jumping.
      slot.started = performance.now() - (slot.lastT - slot.stillTime) * 1000;
    }
    if (patch.uniforms !== undefined) slot.uniforms = patch.uniforms;
    if (patch.stillTime !== undefined) slot.stillTime = patch.stillTime;
    if (patch.maxDpr !== undefined) slot.maxDpr = patch.maxDpr;
    if (patch.fps !== undefined) slot.fps = patch.fps;
    if (patch.onStatus !== undefined) slot.onStatus = patch.onStatus;
    if (patch.stillTime !== undefined && !slot.animate) slot.lastT = patch.stillTime;
    slot.dirty = true;
    this.kick();
  }

  unregister(canvas: HTMLCanvasElement): void {
    this.slots.delete(canvas);
    this.io?.unobserve(canvas);
    this.ro?.unobserve(canvas);
    if (this.slots.size === 0) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private ensureObservers() {
    if (this.io) return;
    this.io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const slot = this.slots.get(e.target as HTMLCanvasElement);
          if (!slot) continue;
          slot.visible = e.isIntersecting;
          if (slot.visible && !slot.drawn) slot.dirty = true;
        }
        this.kick();
      },
      { rootMargin: "120px" },
    );
    this.ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const slot = this.slots.get(e.target as HTMLCanvasElement);
        if (slot) slot.dirty = true;
      }
      this.kick();
    });
    if (!this.listening) {
      this.listening = true;
      document.addEventListener("visibilitychange", () => this.kick());
    }
  }

  private ensureContext() {
    if (this.gl || this.unavailable) return;
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "low-power",
    });
    if (!gl) {
      this.unavailable = true;
      return;
    }
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      this.programs.clear();
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.lost = false;
      this.setupGeometry();
      for (const s of this.slots.values()) s.dirty = true;
      this.kick();
    });
    this.glCanvas = canvas;
    this.gl = gl;
    this.setupGeometry();
  }

  private setupGeometry() {
    const gl = this.gl;
    if (!gl) return;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    // One triangle that covers the viewport.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private load(src: string) {
    if (this.sources.has(src) || this.failedSources.has(src)) return;
    loadSource(src)
      .then((text) => {
        this.sources.set(src, text);
        for (const s of this.slots.values()) if (s.src === src) s.dirty = true;
        this.kick();
      })
      .catch((err: unknown) => {
        console.warn(err);
        this.failedSources.add(src);
        for (const s of this.slots.values()) if (s.src === src) s.onStatus(false);
      });
  }

  private program(src: string): Program | null {
    const cached = this.programs.get(src);
    if (cached) return cached;
    const gl = this.gl;
    const fragment = this.sources.get(src);
    if (!gl || !fragment || this.lost) return null;
    try {
      const compile = (type: number, source: string) => {
        const sh = gl.createShader(type);
        if (!sh) throw new Error("createShader failed");
        gl.shaderSource(sh, source);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(`${src}: ${gl.getShaderInfoLog(sh) ?? "compile error"}`);
        return sh;
      };
      const program = gl.createProgram();
      if (!program) return null;
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
      gl.bindAttribLocation(program, 0, "a_pos");
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`${src}: ${gl.getProgramInfoLog(program) ?? "link error"}`);
      const specs = parseUniforms(fragment);
      const locations = new Map<string, WebGLUniformLocation>();
      for (const s of specs) {
        const loc = gl.getUniformLocation(program, s.name);
        if (loc) locations.set(s.name, loc);
      }
      const p = { program, specs, locations };
      this.programs.set(src, p);
      return p;
    } catch (err) {
      console.warn(err);
      this.failedSources.add(src);
      this.sources.delete(src);
      for (const s of this.slots.values()) if (s.src === src) s.onStatus(false);
      return null;
    }
  }

  private kick() {
    if (this.raf || this.unavailable || this.lost) return;
    if (document.visibilityState !== "visible") return;
    for (const s of this.slots.values()) {
      if (s.visible && (s.dirty || s.animate)) {
        this.raf = requestAnimationFrame(this.loop);
        return;
      }
    }
  }

  private readonly loop = (now: number) => {
    this.raf = 0;
    if (document.visibilityState !== "visible" || this.lost) return;
    let more = false;
    for (const s of this.slots.values()) {
      if (!s.visible) continue;
      const due = s.animate && now - s.lastDraw >= 1000 / s.fps - 2;
      if (s.dirty || due) {
        const t = s.animate ? s.stillTime + (now - s.started) / 1000 : s.lastT;
        if (this.draw(s, t)) {
          s.lastDraw = now;
          s.dirty = false;
        }
      }
      if (s.animate || s.dirty) more = true;
    }
    if (more) this.raf = requestAnimationFrame(this.loop);
  };

  private draw(s: Slot, t: number): boolean {
    const gl = this.gl;
    const glCanvas = this.glCanvas;
    if (!gl || !glCanvas) return false;
    const prog = this.program(s.src);
    if (!prog) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, s.maxDpr);
    const cw = s.canvas.clientWidth;
    const ch = s.canvas.clientHeight;
    if (cw === 0 || ch === 0) return true;
    const w = Math.min(MAX_SIDE, Math.max(1, Math.round(cw * dpr)));
    const h = Math.min(MAX_SIDE, Math.max(1, Math.round(ch * dpr)));
    if (s.canvas.width !== w || s.canvas.height !== h) {
      s.canvas.width = w;
      s.canvas.height = h;
      s.ctx = null;
    }
    if (glCanvas.width < w || glCanvas.height < h) {
      glCanvas.width = Math.min(MAX_SIDE, Math.max(glCanvas.width, w));
      glCanvas.height = Math.min(MAX_SIDE, Math.max(glCanvas.height, h));
    }
    s.ctx ??= s.canvas.getContext("2d", { alpha: false });
    if (!s.ctx) return false;

    gl.useProgram(prog.program);
    gl.viewport(0, 0, w, h);
    const over = s.uniforms ?? {};
    for (const spec of prog.specs) {
      const loc = prog.locations.get(spec.name);
      if (!loc) continue;
      if (spec.role === "resolution") gl.uniform2f(loc, w, h);
      else if (spec.role === "time") gl.uniform1f(loc, t);
      else {
        const given = over[spec.name];
        const v = given === undefined ? spec.defaultValue : toFloats(spec, given);
        if (v) setUniform(gl, loc, v);
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // GL's origin is bottom-left: the w×h image sits at the bottom of the shared buffer.
    s.ctx.drawImage(glCanvas, 0, glCanvas.height - h, w, h, 0, 0, w, h);
    s.lastT = t;
    if (!s.drawn) {
      s.drawn = true;
      s.onStatus(true);
    }
    return true;
  }
}

let pool: ShaderPool | null = null;
export function shaderPool(): ShaderPool {
  pool ??= new ShaderPool();
  return pool;
}
