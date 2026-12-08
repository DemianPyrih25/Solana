"use client";

import { useEffect, useState } from "react";
import { parseUniforms, toFloats } from "@/components/shader/glsl";
import { GRAIN_FILLS, type GrainFillName } from "@/lib/grain-fills";

/** Fills at least this big (CSS px²) get a poster. */
const MIN_AREA = 40_000;
const VERTEX = "attribute vec2 a_pos;void main(){gl_Position=vec4(a_pos,0.0,1.0);}";

async function render(name: GrainFillName, theme: "light" | "dark", still: number): Promise<Blob> {
  const fill = GRAIN_FILLS[name];
  // Half the node's size: posters only show for a moment (or without WebGL), so keep them light.
  const w = Math.round(fill.size[0] / 2);
  const h = Math.round(fill.size[1] / 2);
  const src = await fetch(`/shaders/before-${fill.shader}.glsl`).then((r) => r.text());
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const gl = canvas.getContext("webgl", { preserveDrawingBuffer: true, antialias: false, alpha: false });
  if (!gl) throw new Error("no WebGL");
  const sh = (type: number, s: string) => {
    const x = gl.createShader(type)!;
    gl.shaderSource(x, s);
    gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? "compile");
    return x;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, src));
  gl.bindAttribLocation(prog, 0, "a_pos");
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.viewport(0, 0, w, h);
  const uniforms: Record<string, unknown> = theme === "dark" ? fill.dark : fill.light;
  for (const spec of parseUniforms(src)) {
    const loc = gl.getUniformLocation(prog, spec.name);
    if (!loc) continue;
    if (spec.role === "resolution") gl.uniform2f(loc, w, h);
    else if (spec.role === "time") gl.uniform1f(loc, still);
    else {
      const given = uniforms[spec.name] as string | number | undefined;
      const v = given === undefined ? spec.defaultValue : toFloats(spec, given);
      if (!v) continue;
      if (v.length === 1) gl.uniform1f(loc, v[0] ?? 0);
      else if (v.length === 2) gl.uniform2f(loc, v[0] ?? 0, v[1] ?? 0);
      else if (v.length === 3) gl.uniform3f(loc, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
      else gl.uniform4f(loc, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0);
    }
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", 0.82));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  if (!blob) throw new Error("toBlob failed");
  return blob;
}

export function PosterRenderer() {
  const [log, setLog] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const names = (Object.keys(GRAIN_FILLS) as GrainFillName[]).filter((n) => GRAIN_FILLS[n].size[0] * GRAIN_FILLS[n].size[1] >= MIN_AREA);
      const done: string[] = [];
      for (const name of names) {
        for (const theme of ["light", "dark"] as const) {
          if (cancelled) return;
          try {
            const blob = await render(name, theme, 6);
            const r = await fetch(`/dev/posters/save?name=${encodeURIComponent(`${name}-${theme}`)}`, { method: "POST", body: blob });
            if (!r.ok) throw new Error(`save ${r.status}`);
            done.push(`${name}-${theme}`);
            setLog((l) => [...l, `ok ${name} ${theme}`]);
          } catch (e) {
            setLog((l) => [...l, `FAIL ${name} ${theme}: ${String(e)}`]);
          }
        }
      }
      const r = await fetch("/dev/posters/save?manifest=1", { method: "POST", body: JSON.stringify(done) });
      setLog((l) => [...l, r.ok ? `manifest written (${done.length})` : `manifest FAIL ${r.status}`, "DONE"]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <pre id="poster-log" className="whitespace-pre-wrap p-6 font-mono text-[12px]">
      {log.join("\n")}
    </pre>
  );
}
