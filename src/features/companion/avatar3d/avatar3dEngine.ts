/**
 * avatar3dEngine — dependency-free WebGL2 renderer for the real-3D
 * Joya / Joy companion (opt-in beta; 2.5D Avatar2D stays default).
 *
 * Why no three.js: the companion bundle budget forbids a new heavy
 * dependency, and this module is only reached through a dynamic
 * import() from Avatar3D, so it forms its own lazy chunk and never
 * enters the entry bundle or the PWA precache. The model file is
 * fetched only when Avatar3D mounts with an explicit modelUrl, for
 * the chosen companion only, and is never precached.
 *
 * Model contract (see docs/companion-3d-avatar.md): a static posed
 * bust exported from Blender/MPFB as .glb — no skinning needed at
 * runtime (arms are posed down in Blender and the armature applied
 * before export). Face motion is morph targets (shape keys) driven
 * on the GPU: morph position deltas are packed into an RGBA32F
 * texture and blended in the vertex shader by gl_VertexID, so a
 * 19k-vertex head with ~20 morphs costs one draw call and no
 * per-frame CPU vertex work. Eye meshes named EyeL/EyeR (or
 * containing "eye") rotate for gaze; everything else is morphs.
 *
 * Lip-sync is connected to the real voice pipeline, not a timer
 * alone: the mouth shape comes from Avatar2D's viseme timeline over
 * the exact `spokenText` (EN / BN script / Roman Bangla) positioned
 * by `progressRef` (MP3 clock) or speechStartedAt+duration, and the
 * *amount* of mouth opening is scaled every frame by the live
 * voice amplitude in `mouthRef` (voice.ts onAmplitude). Without
 * spokenText the shape is amplitude-only. Attack is fast (~45 ms)
 * and release slower (~110 ms) so consonant closures read without
 * snapping. This is viseme-lite, not true phoneme lip-sync — the
 * same honest limit as the 2.5D renderer.
 *
 * Human-feel: irregular blinking (occasional double), gaze
 * saccades with dwell (listening = eye contact, thinking = away),
 * head micro-motion + breathing, concerned = soft brow + lip press
 * (never wide-eye startle). Rendering pauses off-screen/hidden,
 * DPR is capped at 1.75, an FPS watchdog reports sustained <20 fps
 * so Avatar3D can fall back to 2.5D, and everything is disposed.
 */
import {
  amplitudeViseme,
  estimateSpeechMs,
  visemeAtProgress,
  visemeSequence,
  type MouthShape,
} from '../Avatar2D';
import type { AvatarExpression, CompanionLang } from '../companionTypes';

export interface Avatar3DFrameState {
  expression: AvatarExpression;
  state: 'idle' | 'speaking';
  spokenText?: string;
  language: CompanionLang;
  /** Live voice amplitude 0..1 (voice.ts onAmplitude via mouthRef). */
  mouthRef: { current: number };
  progressRef?: { current: number | null };
  speechStartedAt?: number;
  speechDurationMs?: number;
  listening?: boolean;
  thinking?: boolean;
  guideMode?: boolean;
  reducedMotion: boolean;
}

export interface Avatar3DEngineHandle {
  setFrameState(state: Avatar3DFrameState): void;
  /** Current driven morph weights (proof/debug + tests). */
  morphWeights(): Record<string, number>;
  dispose(): void;
}

export interface Avatar3DEngineOptions {
  canvas: HTMLCanvasElement;
  modelUrl: string;
  initial: Avatar3DFrameState;
  onReady?: () => void;
  onShapeChange?: (shape: MouthShape) => void;
  /** Sustained <20 fps after warmup → caller falls back to 2.5D. */
  onSlowPerformance?: (avgFrameMs: number) => void;
  /** Headless/screenshot only: swiftshader FPS is not a device signal. */
  disableWatchdog?: boolean;
  /** Screenshot/proof hook: freeze blink/gaze at a fixed pose. */
  freezePose?: { blink?: number; gazeX?: number; gazeY?: number };
}

/* ------------------------------------------------------------------ */
/* Face rig vocabulary (pure, unit-tested)                             */
/* ------------------------------------------------------------------ */

/**
 * Morph weights for one mouth shape. Names cover our Blender shape
 * keys and ARKit/Oculus-style GLBs; missing morphs are ignored, so
 * one table drives both. `amount` is the live voice amplitude
 * scaling (0..1): closures (PP) stay firm, vowels open with voice.
 */
export function visemeMorphWeights(
  shape: MouthShape,
  amount: number,
): Record<string, number> {
  const a = Math.max(0, Math.min(1, amount));
  switch (shape) {
    case 'open':
      return { viseme_aa: 0.72 * a, jawOpen: 0.34 * a };
    case 'oo':
      return {
        viseme_U: 0.95 * Math.max(a, 0.55),
        viseme_O: 0.4 * a,
        mouthPucker: 0.55 * Math.max(a, 0.55),
        jawOpen: 0.12 * a,
      };
    case 'ee':
      return {
        viseme_E: 0.8 * Math.max(a, 0.5),
        viseme_I: 0.5 * a,
        mouthStretch: 0.35 * Math.max(a, 0.5),
        mouthStretchLeft: 0.25 * a,
        mouthStretchRight: 0.25 * a,
        jawOpen: 0.1 * a,
      };
    case 'closed':
      return { viseme_PP: 0.9, mouthPucker: 0.18 };
  }
}

/** Expression morphs. Concerned is calm-guide, never startled. */
export function expressionMorphWeights(
  expression: AvatarExpression,
  guideMode: boolean,
): Record<string, number> {
  if (guideMode || expression === 'concerned') {
    return {
      browInnerUp: 0.5,
      browDownLeft: 0.12,
      browDownRight: 0.12,
      mouthFrown: 0.22,
      mouthFrownLeft: 0.22,
      mouthFrownRight: 0.22,
      mouthPucker: 0.12,
    };
  }
  if (expression === 'smile') {
    return {
      mouthSmile: 0.75,
      mouthSmileLeft: 0.75,
      mouthSmileRight: 0.75,
      cheekSquintLeft: 0.4,
      cheekSquintRight: 0.4,
      eyeSquintLeft: 0.12,
      eyeSquintRight: 0.12,
    };
  }
  return { mouthSmile: 0.16, mouthSmileLeft: 0.16, mouthSmileRight: 0.16 };
}

/**
 * Voice amplitude → mouth-opening amount. Real TTS/MP3 amplitude
 * rarely reaches 1, so expand the useful range; a speaking floor
 * keeps the mouth alive if the amplitude path is silent (e.g. some
 * TTS engines report no level), while true pauses (shape closed)
 * still close it via the viseme timeline.
 */
export function amplitudeToAmount(amplitude: number, speaking: boolean): number {
  if (!speaking) return 0;
  const expanded = Math.pow(Math.max(0, Math.min(1, amplitude)), 0.65) * 1.25;
  return Math.max(0.45, Math.min(1, expanded));
}

/** Blink envelope 0→1→0 over ~320 ms, eased (slow, calm). */
export function blinkWeight(elapsedMs: number): number {
  if (elapsedMs <= 0 || elapsedMs >= 320) return 0;
  return Math.sin((elapsedMs / 320) * Math.PI) ** 1.5;
}

export function nextBlinkDelayMs(random: () => number, doubleBlink: boolean): number {
  return doubleBlink ? 340 + random() * 160 : 1900 + random() * 3400;
}

/** Normalise morph names across exporters (AK_/AA_VI_ prefixes etc). */
export function normalizeMorphName(raw: string): string {
  return raw
    .replace(/^AK_\d+_/, '')
    .replace(/^AA_VI_\d+_/, 'viseme_')
    .replace(/^[A-Z]/, (c) => c.toLowerCase());
}

/* ------------------------------------------------------------------ */
/* Minimal GLB loader                                                  */
/* ------------------------------------------------------------------ */

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
  sparse?: {
    count: number;
    indices: { bufferView: number; byteOffset?: number; componentType: number };
    values: { bufferView: number; byteOffset?: number };
  };
}
interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  targets?: Record<string, number>[];
  mode?: number;
}
interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  matrix?: number[];
}
interface Gltf {
  scene?: number;
  scenes: { nodes: number[] }[];
  nodes: GltfNode[];
  meshes: { name?: string; primitives: GltfPrimitive[]; extras?: { targetNames?: string[] } }[];
  materials?: {
    name?: string;
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      baseColorTexture?: { index: number };
      roughnessFactor?: number;
      metallicFactor?: number;
    };
    alphaMode?: string;
    alphaCutoff?: number;
    doubleSided?: boolean;
  }[];
  textures?: { source?: number }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string }[];
  accessors: GltfAccessor[];
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  extras?: { companionFrame?: { focusY?: number; height?: number } };
}

const COMPONENT_SIZE: Record<number, number> = {
  5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4,
};
const TYPE_COUNT: Record<string, number> = {
  SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16,
};

function readAccessor(gltf: Gltf, bin: ArrayBuffer, index: number): Float32Array | Uint32Array {
  const acc = gltf.accessors[index];
  if (acc.sparse) {
    // Sparse accessor (Blender morph deltas): zeros + indexed overrides.
    const comps = TYPE_COUNT[acc.type];
    const out = new Float32Array(acc.count * comps);
    const idxView = gltf.bufferViews[acc.sparse.indices.bufferView];
    const valView = gltf.bufferViews[acc.sparse.values.bufferView];
    const dv = new DataView(bin);
    const idxSize = COMPONENT_SIZE[acc.sparse.indices.componentType];
    for (let i = 0; i < acc.sparse.count; i += 1) {
      const io = (idxView.byteOffset ?? 0) + (acc.sparse.indices.byteOffset ?? 0) + i * idxSize;
      const vertex = acc.sparse.indices.componentType === 5125
        ? dv.getUint32(io, true)
        : acc.sparse.indices.componentType === 5123
          ? dv.getUint16(io, true)
          : dv.getUint8(io);
      const vo = (valView.byteOffset ?? 0) + (acc.sparse.values.byteOffset ?? 0) + i * comps * 4;
      for (let c = 0; c < comps; c += 1) {
        out[vertex * comps + c] = dv.getFloat32(vo + c * 4, true);
      }
    }
    return out;
  }
  const view = gltf.bufferViews[acc.bufferView ?? 0];
  const comps = TYPE_COUNT[acc.type];
  const size = COMPONENT_SIZE[acc.componentType];
  const stride = view.byteStride ?? size * comps;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const dv = new DataView(bin);
  const isIndex = acc.type === 'SCALAR' && acc.componentType !== 5126;
  if (isIndex) {
    const out = new Uint32Array(acc.count);
    for (let i = 0; i < acc.count; i += 1) {
      const o = base + i * stride;
      out[i] =
        acc.componentType === 5125
          ? dv.getUint32(o, true)
          : acc.componentType === 5123
            ? dv.getUint16(o, true)
            : dv.getUint8(o);
    }
    return out;
  }
  const out = new Float32Array(acc.count * comps);
  for (let i = 0; i < acc.count; i += 1) {
    for (let c = 0; c < comps; c += 1) {
      const o = base + i * stride + c * size;
      let v: number;
      switch (acc.componentType) {
        case 5126: v = dv.getFloat32(o, true); break;
        case 5123: v = dv.getUint16(o, true) / 65535; break;
        case 5121: v = dv.getUint8(o) / 255; break;
        case 5122: v = Math.max(-1, dv.getInt16(o, true) / 32767); break;
        case 5120: v = Math.max(-1, dv.getInt8(o) / 127); break;
        default: v = dv.getUint32(o, true); break;
      }
      out[i * comps + c] = v;
    }
  }
  return out;
}

/* 4x4 matrices, column-major (glTF / WebGL convention). */
type Mat4 = Float32Array;
const matIdentity = (): Mat4 => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
function matMul(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c += 1)
    for (let r = 0; r < 4; r += 1) {
      let s = 0;
      for (let k = 0; k < 4; k += 1) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}
function matTRS(t: number[], q: number[], s: number[]): Mat4 {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return new Float32Array([
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ]);
}
function matPerspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const o = new Float32Array(16);
  o[0] = f / aspect; o[5] = f;
  o[10] = (far + near) / (near - far); o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}
const matTranslate = (x: number, y: number, z: number): Mat4 =>
  matTRS([x, y, z], [0, 0, 0, 1], [1, 1, 1]);
const matRotateX = (a: number): Mat4 =>
  matTRS([0, 0, 0], [Math.sin(a / 2), 0, 0, Math.cos(a / 2)], [1, 1, 1]);
const matRotateY = (a: number): Mat4 =>
  matTRS([0, 0, 0], [0, Math.sin(a / 2), 0, Math.cos(a / 2)], [1, 1, 1]);
const matRotateZ = (a: number): Mat4 =>
  matTRS([0, 0, 0], [0, 0, Math.sin(a / 2), Math.cos(a / 2)], [1, 1, 1]);

/* ------------------------------------------------------------------ */
/* Shaders                                                             */
/* ------------------------------------------------------------------ */

const MAX_MORPHS = 28;
const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
uniform mat4 uMvp;
uniform mat4 uModel;
uniform sampler2D uMorphTex;   // width=vertexCount, height=morphCount, RGBA32F deltas
uniform float uMorphWeights[${MAX_MORPHS}];
uniform int uMorphCount;
uniform int uVertexCount;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
void main() {
  vec3 pos = aPos;
  for (int i = 0; i < ${MAX_MORPHS}; i++) {
    if (i >= uMorphCount) break;
    float w = uMorphWeights[i];
    if (w != 0.0) {
      pos += w * texelFetch(uMorphTex, ivec2(gl_VertexID, i), 0).xyz;
    }
  }
  vec4 world = uModel * vec4(pos, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vUv = aUv;
  gl_Position = uMvp * vec4(pos, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
uniform sampler2D uMap;
uniform vec4 uBaseColor;
uniform float uHasMap;
uniform float uRoughness;
uniform float uAlphaCutoff;
uniform float uSkin;      // 1 = skin (wrap diffuse + warm fresnel SSS)
uniform float uNight;     // 0 day .. 1 night dimming
uniform vec3 uCamPos;
out vec4 outColor;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec4 base = uBaseColor;
  if (uHasMap > 0.5) base *= texture(uMap, vUv);
  if (base.a < uAlphaCutoff) discard;
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  // Calm three-point studio: warm key, cool fill, rim from behind.
  vec3 keyDir = normalize(vec3(0.55, 0.75, 0.85));
  vec3 fillDir = normalize(vec3(-0.7, 0.15, 0.6));
  vec3 rimDir = normalize(vec3(-0.45, 0.55, -0.85));
  float wrap = uSkin * 0.45;
  float key = clamp((dot(N, keyDir) + wrap) / (1.0 + wrap), 0.0, 1.0);
  key = pow(key, 1.25);
  float fill = clamp(dot(N, fillDir) * 0.5 + 0.5, 0.0, 1.0);
  float rim = pow(clamp(dot(N, rimDir) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  vec3 hemi = mix(vec3(0.26, 0.24, 0.22), vec3(0.44, 0.47, 0.45), N.y * 0.5 + 0.5);
  vec3 H = normalize(keyDir + V);
  float shininess = mix(90.0, 14.0, uRoughness);
  float spec = pow(max(dot(N, H), 0.0), shininess) * mix(0.34, 0.05, uRoughness);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 sss = uSkin * fresnel * vec3(0.30, 0.10, 0.06) * key;
  vec3 col = base.rgb * (hemi + key * vec3(0.92, 0.86, 0.78) + fill * vec3(0.20, 0.24, 0.28));
  col += base.rgb * rim * vec3(0.35, 0.42, 0.45);
  col += spec * vec3(1.0, 0.97, 0.92) + sss;
  col *= mix(1.0, 0.78, uNight);
  col = aces(col * 1.04);
  col = pow(col, vec3(1.0 / 2.2));
  outColor = vec4(col, base.a);
}`;

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

interface DrawItem {
  vao: WebGLVertexArrayObject;
  indexCount: number;
  indexType: number;
  nodeMatrix: Mat4;
  nodeName: string;
  morphNames: string[];
  morphTex: WebGLTexture | null;
  vertexCount: number;
  texture: WebGLTexture | null;
  baseColor: [number, number, number, number];
  roughness: number;
  alphaCutoff: number;
  transparent: boolean;
  doubleSided: boolean;
  isSkin: boolean;
  isEye: boolean;
  eyeSide: number; // -1 left, +1 right, 0 n/a
  center: [number, number, number];
}

export async function createAvatar3DEngine(
  options: Avatar3DEngineOptions,
): Promise<Avatar3DEngineHandle> {
  const { canvas } = options;
  let frame = options.initial;
  let disposed = false;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  });
  if (!gl) throw new Error('WebGL2 unavailable');
  if (!gl.getExtension('EXT_color_buffer_float')) {
    // RGBA32F texelFetch sampling works without render-to-float in
    // WebGL2 core; extension absence is fine, kept as a probe only.
  }

  const compile = (type: number, src: string): WebGLShader => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(`shader: ${gl.getShaderInfoLog(sh)}`);
    }
    return sh;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
  }
  const uni = (name: string) => gl.getUniformLocation(program, name);
  const uMvp = uni('uMvp'), uModel = uni('uModel'), uMorphTex = uni('uMorphTex');
  const uMorphCount = uni('uMorphCount'), uVertexCount = uni('uVertexCount');
  const uMap = uni('uMap'), uBaseColor = uni('uBaseColor'), uHasMap = uni('uHasMap');
  const uRoughness = uni('uRoughness'), uAlphaCutoff = uni('uAlphaCutoff');
  const uSkin = uni('uSkin'), uNight = uni('uNight'), uCamPos = uni('uCamPos');
  const uWeights = gl.getUniformLocation(program, 'uMorphWeights[0]');

  /* ---- fetch + parse GLB ---- */
  const response = await fetch(options.modelUrl);
  if (!response.ok) throw new Error(`model fetch ${response.status}`);
  // Models ship as .glb.b64 text (same posture as learning audio:
  // binary assets travel as base64 in this repo); decode to bytes.
  // A plain .glb URL still works for local preview builds.
  let buffer: ArrayBuffer;
  if (options.modelUrl.endsWith('.b64')) {
    const binary = atob((await response.text()).replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    buffer = bytes.buffer;
  } else {
    buffer = await response.arrayBuffer();
  }
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLength = dv.getUint32(12, true);
  const gltf = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)),
  ) as Gltf;
  let bin = new ArrayBuffer(0);
  const binHeader = 20 + jsonLength;
  if (binHeader + 8 <= buffer.byteLength) {
    const binLength = dv.getUint32(binHeader, true);
    bin = buffer.slice(binHeader + 8, binHeader + 8 + binLength);
  }

  /* ---- textures ---- */
  const textureCache = new Map<number, WebGLTexture | null>();
  const loadTexture = async (texIndex: number): Promise<WebGLTexture | null> => {
    if (textureCache.has(texIndex)) return textureCache.get(texIndex) ?? null;
    const tex = gltf.textures?.[texIndex];
    const image = tex?.source != null ? gltf.images?.[tex.source] : undefined;
    let result: WebGLTexture | null = null;
    if (image?.bufferView != null) {
      const view = gltf.bufferViews[image.bufferView];
      const bytes = new Uint8Array(
        bin,
        view.byteOffset ?? 0,
        view.byteLength,
      );
      const blob = new Blob([bytes.slice()], { type: image.mimeType ?? 'image/png' });
      const bitmap = await createImageBitmap(blob);
      result = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, result);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      bitmap.close();
    }
    textureCache.set(texIndex, result);
    return result;
  };

  /* ---- build draw items ---- */
  const items: DrawItem[] = [];
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const dummyTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, dummyTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(4));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  const visit = async (nodeIndex: number, parent: Mat4): Promise<void> => {
    const node = gltf.nodes[nodeIndex];
    const local = node.matrix
      ? new Float32Array(node.matrix)
      : matTRS(
          node.translation ?? [0, 0, 0],
          node.rotation ?? [0, 0, 0, 1],
          node.scale ?? [1, 1, 1],
        );
    const world = matMul(parent, local);
    if (node.mesh != null) {
      const mesh = gltf.meshes[node.mesh];
      const targetNames = (mesh.extras?.targetNames ?? []).map(normalizeMorphName);
      for (const prim of mesh.primitives) {
        if ((prim.mode ?? 4) !== 4) continue;
        const pos = readAccessor(gltf, bin, prim.attributes.POSITION) as Float32Array;
        const vertexCount = pos.length / 3;
        const normal = prim.attributes.NORMAL != null
          ? (readAccessor(gltf, bin, prim.attributes.NORMAL) as Float32Array)
          : new Float32Array(vertexCount * 3).fill(0);
        const uv = prim.attributes.TEXCOORD_0 != null
          ? (readAccessor(gltf, bin, prim.attributes.TEXCOORD_0) as Float32Array)
          : new Float32Array(vertexCount * 2);
        const indices = prim.indices != null
          ? (readAccessor(gltf, bin, prim.indices) as Uint32Array)
          : Uint32Array.from({ length: vertexCount }, (_, i) => i);
        // bounds in world space (approx: transform corners of local bbox)
        const center: [number, number, number] = [0, 0, 0];
        for (let i = 0; i < vertexCount; i += 1) {
          const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
          const wx = world[0] * x + world[4] * y + world[8] * z + world[12];
          const wy = world[1] * x + world[5] * y + world[9] * z + world[13];
          const wz = world[2] * x + world[6] * y + world[10] * z + world[14];
          center[0] += wx; center[1] += wy; center[2] += wz;
          bounds.min[0] = Math.min(bounds.min[0], wx);
          bounds.min[1] = Math.min(bounds.min[1], wy);
          bounds.min[2] = Math.min(bounds.min[2], wz);
          bounds.max[0] = Math.max(bounds.max[0], wx);
          bounds.max[1] = Math.max(bounds.max[1], wy);
          bounds.max[2] = Math.max(bounds.max[2], wz);
        }
        center[0] /= vertexCount; center[1] /= vertexCount; center[2] /= vertexCount;

        const vao = gl.createVertexArray()!;
        gl.bindVertexArray(vao);
        const bindAttr = (loc: number, data: Float32Array, comps: number) => {
          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, comps, gl.FLOAT, false, 0, 0);
        };
        bindAttr(0, pos, 3);
        bindAttr(1, normal, 3);
        bindAttr(2, uv, 2);
        const ibo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        gl.bindVertexArray(null);

        // morph deltas → RGBA32F texture (width=verts, height=morphs)
        const morphNames = (prim.targets ?? []).map(
          (_, i) => targetNames[i] ?? `morph${i}`,
        ).slice(0, MAX_MORPHS);
        let morphTex: WebGLTexture | null = null;
        if (morphNames.length > 0) {
          const data = new Float32Array(vertexCount * morphNames.length * 4);
          morphNames.forEach((_, mi) => {
            const target = prim.targets![mi];
            if (target.POSITION == null) return;
            const delta = readAccessor(gltf, bin, target.POSITION) as Float32Array;
            for (let v = 0; v < vertexCount; v += 1) {
              const o = (mi * vertexCount + v) * 4;
              data[o] = delta[v * 3];
              data[o + 1] = delta[v * 3 + 1];
              data[o + 2] = delta[v * 3 + 2];
            }
          });
          morphTex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, morphTex);
          gl.texImage2D(
            gl.TEXTURE_2D, 0, gl.RGBA32F, vertexCount, morphNames.length,
            0, gl.RGBA, gl.FLOAT, data,
          );
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        }

        const material = prim.material != null ? gltf.materials?.[prim.material] : undefined;
        const pbr = material?.pbrMetallicRoughness;
        const base = pbr?.baseColorFactor ?? [1, 1, 1, 1];
        const texture = pbr?.baseColorTexture
          ? await loadTexture(pbr.baseColorTexture.index)
          : null;
        const name = `${node.name ?? ''} ${mesh.name ?? ''} ${material?.name ?? ''}`.toLowerCase();
        const isEye = /eye/.test(name) && !/brow|lash|lid/.test(name);
        items.push({
          vao,
          indexCount: indices.length,
          indexType: gl.UNSIGNED_INT,
          nodeMatrix: world,
          nodeName: node.name ?? '',
          morphNames,
          morphTex,
          vertexCount,
          texture,
          baseColor: [base[0], base[1], base[2], base[3] ?? 1],
          roughness: pbr?.roughnessFactor ?? 0.75,
          alphaCutoff: material?.alphaMode === 'MASK' ? (material.alphaCutoff ?? 0.5) : 0,
          transparent: material?.alphaMode === 'BLEND',
          doubleSided: Boolean(material?.doubleSided),
          isSkin: /skin|body|head|face/.test(name),
          isEye,
          eyeSide: /left|_l\b|eye\.l/.test(name) ? -1 : 1,
          center,
        });
      }
    }
    for (const child of node.children ?? []) await visit(child, world);
  };
  const sceneNodes = gltf.scenes[gltf.scene ?? 0]?.nodes ?? [];
  for (const n of sceneNodes) await visit(n, matIdentity());
  if (items.length === 0) throw new Error('model has no drawable meshes');
  // opaque first, transparent (hair tips, lashes) last
  items.sort((a, b) => Number(a.transparent) - Number(b.transparent));

  const modelHeight = bounds.max[1] - bounds.min[1];
  const frameSpec = gltf.extras?.companionFrame;
  const frameHeight = frameSpec?.height ?? Math.min(modelHeight * 0.72, 0.6);
  const focusY = frameSpec?.focusY ?? bounds.max[1] - frameHeight * 0.36;
  const centerX = (bounds.min[0] + bounds.max[0]) / 2;
  const centerZ = (bounds.min[2] + bounds.max[2]) / 2;

  /* ---- animation state ---- */
  const currentWeights = new Map<string, number>();
  let currentShape: MouthShape = 'closed';
  let blinkStartedAt = -1;
  let nextBlinkAt = performance.now() + 1300;
  let pendingDouble = false;
  let gaze = { x: 0, y: 0 };
  let gazeGoal = { x: 0, y: 0 };
  let nextGazeAt = 0;
  let visible = true;
  let raf = 0;
  let lastT = performance.now();
  const startedAt = performance.now();
  let slowCount = 0;
  let slowTotal = 0;
  let watchdogFired = false;
  let sequenceCache: { text: string; seq: ReturnType<typeof visemeSequence> } | null = null;

  const intersection = new IntersectionObserver(
    (entries) => { visible = entries[0]?.isIntersecting ?? true; },
    { threshold: 0.02 },
  );
  intersection.observe(canvas);

  const shapeForFrame = (now: number): MouthShape => {
    if (frame.state !== 'speaking') return 'closed';
    if (frame.reducedMotion) return 'open';
    const amplitude = frame.mouthRef.current ?? 0;
    if (frame.spokenText) {
      if (!sequenceCache || sequenceCache.text !== frame.spokenText) {
        sequenceCache = { text: frame.spokenText, seq: visemeSequence(frame.spokenText) };
      }
      let progress = frame.progressRef?.current ?? null;
      if (progress == null && frame.speechStartedAt != null) {
        const duration = frame.speechDurationMs
          ?? estimateSpeechMs(frame.spokenText, frame.language);
        progress = (now - frame.speechStartedAt) / Math.max(duration, 1);
      }
      if (progress != null) {
        const shape = visemeAtProgress(sequenceCache.seq, Math.min(progress, 1));
        return amplitude > 0 && amplitude < 0.05 && shape !== 'closed' ? 'closed' : shape;
      }
      // Text known but no clock yet: shape from amplitude, amount too.
      return amplitudeViseme(Math.max(amplitude, 0.35));
    }
    return amplitudeViseme(amplitude);
  };

  const render = (now: number) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(2, Math.round((canvas.clientWidth || 360) * dpr));
    const h = Math.max(2, Math.round((canvas.clientHeight || 450) * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const still = frame.reducedMotion;
    const t = now / 1000;
    const breathe = still ? 0 : Math.sin(t * ((2 * Math.PI) / 5.2));
    const nod = !still && frame.listening ? Math.max(0, Math.sin(t * 1.7)) * 0.018 : 0;
    const tilt = frame.guideMode || frame.expression === 'concerned'
      ? 0.04
      : frame.listening ? 0.028 : 0.01;
    const headRotY = still ? 0 : gaze.x * 0.16 + Math.sin(t * 0.37) * 0.014;
    const headRotX = still ? 0 : -gaze.y * 0.07 + breathe * 0.006 + nod;
    const headRotZ = still ? 0 : Math.sin(t * 0.23) * tilt;

    // Rotate the whole bust around the neck pivot (focus point).
    const pivotY = focusY - frameHeight * 0.32;
    const group = matMul(
      matTranslate(centerX, pivotY + breathe * 0.0035, centerZ),
      matMul(
        matRotateY(headRotY),
        matMul(matRotateX(headRotX), matMul(matRotateZ(headRotZ),
          matTranslate(-centerX, -pivotY, -centerZ))),
      ),
    );
    const aspect = w / h;
    const fov = 0.5; // ~28.6°
    const dist = frameHeight / 2 / Math.tan(fov / 2);
    const camPos: [number, number, number] = [centerX, focusY + frameHeight * 0.03, centerZ + dist];
    const view = matTranslate(-camPos[0], -camPos[1], -camPos[2]);
    const proj = matPerspective(fov, aspect, 0.05, 50);
    const viewProj = matMul(proj, view);

    gl.useProgram(program);
    gl.uniform3f(uCamPos, camPos[0], camPos[1], camPos[2]);
    gl.uniform1f(uNight, 0);

    for (const item of items) {
      let model = matMul(group, item.nodeMatrix);
      if (/teeth|tongue/.test(item.nodeName.toLowerCase())) {
        const jaw = currentWeights.get('jawOpen') ?? 0;
        if (jaw > 0.01) {
          model = matMul(matTranslate(0, -jaw * 0.014, jaw * 0.004), model);
        }
      }
      if (item.isEye && !still) {
        // Gaze: rotate eyeball around its own centre.
        const c = item.center;
        const eyeRot = matMul(
          matTranslate(c[0], c[1], c[2]),
          matMul(matRotateY(gaze.x * 0.32), matMul(matRotateX(-gaze.y * 0.22),
            matTranslate(-c[0], -c[1], -c[2]))),
        );
        model = matMul(group, matMul(eyeRot, item.nodeMatrix));
      }
      gl.uniformMatrix4fv(uModel, false, model);
      gl.uniformMatrix4fv(uMvp, false, matMul(viewProj, model));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, item.texture);
      gl.uniform1i(uMap, 0);
      gl.uniform1f(uHasMap, item.texture ? 1 : 0);
      gl.uniform4f(uBaseColor, ...item.baseColor);
      gl.uniform1f(uRoughness, item.roughness);
      gl.uniform1f(uAlphaCutoff, item.alphaCutoff);
      gl.uniform1f(uSkin, item.isSkin ? 1 : 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, item.morphTex ?? dummyTex);
      gl.uniform1i(uMorphTex, 1);
      gl.uniform1i(uMorphCount, item.morphNames.length);
      gl.uniform1i(uVertexCount, item.vertexCount);
      const weights = new Float32Array(MAX_MORPHS);
      item.morphNames.forEach((name, i) => {
        weights[i] = currentWeights.get(name) ?? 0;
      });
      gl.uniform1fv(uWeights, weights);
      if (item.doubleSided) gl.disable(gl.CULL_FACE);
      else {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
      }
      if (item.transparent) gl.depthMask(false);
      gl.bindVertexArray(item.vao);
      gl.drawElements(gl.TRIANGLES, item.indexCount, item.indexType, 0);
      gl.bindVertexArray(null);
      gl.depthMask(true);
    }
  };

  const tick = () => {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    const now = performance.now();
    const dtMs = Math.min(now - lastT, 100);
    lastT = now;
    if (!visible || document.hidden) return;
    if (!watchdogFired && !options.disableWatchdog && now - startedAt > 4000) {
      slowCount += 1;
      slowTotal += dtMs;
      if (slowCount >= 90) {
        const avg = slowTotal / slowCount;
        slowCount = 0;
        slowTotal = 0;
        if (avg > 50) {
          watchdogFired = true;
          options.onSlowPerformance?.(avg);
        }
      }
    }
    const dt = dtMs / 1000;
    const still = frame.reducedMotion;

    /* mouth shape from viseme timeline, amount from live amplitude */
    const shape = shapeForFrame(now);
    if (shape !== currentShape) {
      currentShape = shape;
      canvas.dataset.currentShape = shape;
      options.onShapeChange?.(shape);
    }
    const amount = amplitudeToAmount(
      frame.mouthRef.current ?? 0,
      frame.state === 'speaking',
    );
    const targets = new Map<string, number>();
    const addAll = (weights: Record<string, number>) => {
      for (const [name, w] of Object.entries(weights)) {
        targets.set(name, Math.max(targets.get(name) ?? 0, w));
      }
    };
    addAll(expressionMorphWeights(frame.expression, Boolean(frame.guideMode)));
    if (frame.state === 'speaking') addAll(visemeMorphWeights(shape, amount));

    /* blink */
    let blink = options.freezePose?.blink ?? 0;
    if (!still && options.freezePose?.blink == null) {
      if (blinkStartedAt < 0 && now >= nextBlinkAt) {
        blinkStartedAt = now;
        pendingDouble = !pendingDouble && Math.random() < 0.18;
      }
      if (blinkStartedAt >= 0) {
        blink = blinkWeight(now - blinkStartedAt);
        if (now - blinkStartedAt > 320) {
          blinkStartedAt = -1;
          nextBlinkAt = now + nextBlinkDelayMs(Math.random, pendingDouble);
          pendingDouble = false;
        }
      }
    }
    targets.set('eyeBlinkLeft', blink);
    targets.set('eyeBlinkRight', blink);
    targets.set('eyeBlink', blink);

    /* gaze saccades + dwell */
    if (options.freezePose?.gazeX != null) {
      gaze = { x: options.freezePose.gazeX, y: options.freezePose.gazeY ?? 0 };
    } else if (!still && now >= nextGazeAt) {
      const r = Math.random;
      if (frame.thinking) gazeGoal = { x: (r() - 0.5) * 0.9, y: -0.45 - r() * 0.3 };
      else if (frame.listening) gazeGoal = { x: (r() - 0.5) * 0.22, y: (r() - 0.5) * 0.14 };
      else gazeGoal = { x: (r() - 0.5) * 0.55, y: (r() - 0.5) * 0.3 };
      nextGazeAt = now + 900 + r() * 2200;
    }
    if (!still && options.freezePose?.gazeX == null) {
      const k = Math.min(1, dt * 14);
      gaze = {
        x: gaze.x + (gazeGoal.x - gaze.x) * k,
        y: gaze.y + (gazeGoal.y - gaze.y) * k,
      };
    }

    /* crossfade weights: fast attack for mouth, slower for face */
    const allNames = new Set<string>([
      ...targets.keys(),
      ...currentWeights.keys(),
    ]);
    for (const name of allNames) {
      const target = targets.get(name) ?? 0;
      const current = currentWeights.get(name) ?? 0;
      const isMouth = /viseme|jaw|mouth/.test(name);
      const rate = target > current ? (isMouth ? 22 : 7) : (isMouth ? 9 : 5);
      const next = still && !isMouth
        ? target
        : current + (target - current) * Math.min(1, dt * rate);
      currentWeights.set(name, Math.abs(next) < 0.001 ? 0 : next);
    }

    render(now);
  };
  canvas.dataset.currentShape = 'closed';
  raf = requestAnimationFrame(tick);
  options.onReady?.();

  return {
    setFrameState(state) {
      frame = state;
    },
    morphWeights() {
      return Object.fromEntries(currentWeights);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      intersection.disconnect();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
