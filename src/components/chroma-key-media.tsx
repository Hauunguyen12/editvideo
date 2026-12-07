"use client";
import { useEffect, useRef } from "react";
import type { ClipChromaKey, ClipColorAdjust } from "@/types/timeline";
import {
  computeColorParams,
  despillChannel,
  isNeutralKeyColor,
  parseHexRgb,
} from "@/lib/color-filters";

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2((a_pos.x + 1.0) * 0.5, 1.0 - (a_pos.y + 1.0) * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_tex;
uniform vec3 u_gain;
uniform float u_con;
uniform float u_offset;
uniform float u_sat;
uniform vec3 u_key;
uniform float u_sim;
uniform float u_blend;
uniform float u_despill;
uniform int u_neutral;
uniform int u_spillType;
varying vec2 v_uv;

vec2 rgbToUv(vec3 c) {
  return vec2(
    -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b,
     0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b
  );
}

void main() {
  vec4 tex = texture2D(u_tex, v_uv);
  vec3 c = clamp(tex.rgb * u_gain * u_con + u_offset, 0.0, 1.0);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(luma), c, u_sat), 0.0, 1.0);

  float dist;
  if (u_neutral == 1) {
    dist = distance(c, u_key) / 1.7320508;
  } else {
    dist = distance(rgbToUv(c), rgbToUv(u_key)) / 0.7071068;
  }
  float alpha = tex.a * (u_blend > 0.0001
    ? smoothstep(u_sim, u_sim + u_blend, dist)
    : step(u_sim, dist));

  if (u_despill > 0.001 && u_neutral == 0) {
    if (u_spillType == 1) {
      float lim = mix(c.g, max(c.r, c.b), u_despill);
      if (c.g > max(c.r, c.b)) c.g = min(c.g, lim);
    } else if (u_spillType == 2) {
      float lim = mix(c.b, max(c.r, c.g), u_despill);
      if (c.b > max(c.r, c.g)) c.b = min(c.b, lim);
    }
  }
  gl_FragColor = vec4(c * alpha, alpha);
}`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export default function ChromaKeyMedia({
  frame,
  color,
  chromaKey,
  fit = "cover",
  children,
}: {
  frame: number;
  color?: ClipColorAdjust;
  chromaKey: ClipChromaKey;
  fit?: "cover" | "contain";
  children: React.ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<{
    gl: WebGLRenderingContext;
    program: WebGLProgram;
    tex: WebGLTexture;
  } | null>(null);
  const paramsRef = useRef({ color, chromaKey, fit });
  paramsRef.current = { color, chromaKey, fit };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    glRef.current = { gl, program, tex };
    return () => {
      gl.deleteTexture(tex);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      glRef.current = null;
    };
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const draw = () => {
      const source = wrap.querySelector<HTMLVideoElement | HTMLImageElement>(
        "video, img",
      );
      if (!source) return;
      const isVideo = source instanceof HTMLVideoElement;
      const sw = isVideo ? source.videoWidth : source.naturalWidth;
      const sh = isVideo ? source.videoHeight : source.naturalHeight;
      if (!sw || !sh) return;
      if (isVideo && source.readyState < 2) return;

      const cw = Math.max(2, wrap.clientWidth || sw);
      const ch = Math.max(2, wrap.clientHeight || sh);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      const state = glRef.current;
      if (!state) return;
      const { gl, program, tex } = state;
      const { color: col, chromaKey: key, fit: mode } = paramsRef.current;
      const { rGain, gGain, bGain, bri, con, sat } = computeColorParams(col);
      const [kr, kg, kb] = parseHexRgb(key.color);
      const neutral = isNeutralKeyColor(key.color) ? 1 : 0;
      const spill = despillChannel(key.color);
      const spillType = spill === "green" ? 1 : spill === "blue" ? 2 : 0;

      // Match CSS object-fit cover/contain inside viewport
      const sx = cw / sw;
      const sy = ch / sh;
      const s = mode === "contain" ? Math.min(sx, sy) : Math.max(sx, sy);
      const dw = Math.round(sw * s);
      const dh = Math.round(sh * s);
      const dx = Math.round((cw - dw) / 2);
      const dy = Math.round((ch - dh) / 2);

      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.viewport(dx, dy, dw, dh);
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      try {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          source,
        );
      } catch {
        return;
      }

      gl.uniform3f(gl.getUniformLocation(program, "u_gain"), rGain, gGain, bGain);
      gl.uniform1f(gl.getUniformLocation(program, "u_con"), con);
      gl.uniform1f(
        gl.getUniformLocation(program, "u_offset"),
        0.5 * (1 - con) + bri,
      );
      gl.uniform1f(gl.getUniformLocation(program, "u_sat"), sat);
      gl.uniform3f(gl.getUniformLocation(program, "u_key"), kr, kg, kb);
      gl.uniform1f(gl.getUniformLocation(program, "u_sim"), key.similarity);
      gl.uniform1f(gl.getUniformLocation(program, "u_blend"), key.blend);
      gl.uniform1f(
        gl.getUniformLocation(program, "u_despill"),
        key.despill ?? 0,
      );
      gl.uniform1i(gl.getUniformLocation(program, "u_neutral"), neutral);
      gl.uniform1i(gl.getUniformLocation(program, "u_spillType"), spillType);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const raf = requestAnimationFrame(draw);
    const source = wrap.querySelector<HTMLVideoElement | HTMLImageElement>(
      "video, img",
    );
    let playRaf = 0;
    const loop = () => {
      draw();
      if (source instanceof HTMLVideoElement && !source.paused) {
        playRaf = requestAnimationFrame(loop);
      }
    };
    const onPlay = () => {
      cancelAnimationFrame(playRaf);
      playRaf = requestAnimationFrame(loop);
    };
    source?.addEventListener("loadeddata", draw);
    source?.addEventListener("seeked", draw);
    source?.addEventListener("load", draw);
    source?.addEventListener("play", onPlay);
    if (source instanceof HTMLVideoElement && !source.paused) onPlay();

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(playRaf);
      source?.removeEventListener("loadeddata", draw);
      source?.removeEventListener("seeked", draw);
      source?.removeEventListener("load", draw);
      source?.removeEventListener("play", onPlay);
    };
  }, [frame, color, chromaKey, fit]);

  return (
    <div
      ref={wrapRef}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: 0,
          pointerEvents: "none",
        }}
      >
        {children}
      </div>
      <canvas
        ref={canvasRef}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          zIndex: 2,
        }}
      />
    </div>
  );
}
