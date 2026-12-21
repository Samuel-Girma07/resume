/**
 * Optimized Monochrome WebGL2 Topography Footer (ported to Vanilla TS from React Bits <Topography />)
 * - Pure white contour lines + soft bloom in Dark mode; crisp charcoal contour ink in Light mode
 * - Mobile-optimized: capped DPR, reduced cell grid, sculpt disabled on touch, zero-GPU pause offscreen
 * - Creative scroll handoff: listens to `portfolio:terrain-pulse` & `portfolio:terrain-dock` so the
 *   scroll-driven zig-zag dot physically drops into the mountain ridge and fires a 3D contour wave
 */

import { getPerfProfile } from './perf';

const FOV = 0.32;
const ORBIT = 9;
const NEAR = 0.05;
const FAR = 160;
const HEIGHT = 1.7;
const FREQUENCY = 0.45;
const INTRO_SECONDS = 0.7;
const MAX_PULSES = 4;
const BLOOM_LEVELS = 3;
const SCULPT_SIZE = 256;
const SCULPT_SPAN = 48;
const SUN = new Float32Array([-0.81, 0.58, -0.02]);
const MARKER_SPACING = 1.35;
const MAX_PICK_STEPS = 72;

const COMMON = `
precision highp float;
precision highp int;

uniform float uFrequency;
uniform vec2 uMorph;
uniform sampler2D uSculpt;
uniform float uSculptOn;
uniform vec4 uPulses[${MAX_PULSES}];
uniform vec3 uEye;
uniform vec3 uForward;
uniform vec3 uNear;

uint lattice(ivec2 p) {
  uvec2 q = uvec2(p + 1073741824);
  uint h = q.x * 2654435761u + q.y * 2246822519u;
  h = (h ^ (h >> 15u)) * 739982445u;
  h = (h ^ (h >> 12u)) * 695872825u;
  return h ^ (h >> 15u);
}

float corner(ivec2 c, vec2 f) {
  uint h = lattice(c);
  vec2 g = vec2(float(h & 65535u), float(h >> 16u)) / 32767.5 - 1.0;
  return dot(g, f);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  ivec2 c = ivec2(i);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = corner(c, f);
  float b = corner(c + ivec2(1, 0), f - vec2(1.0, 0.0));
  float d = corner(c + ivec2(0, 1), f - vec2(0.0, 1.0));
  float e = corner(c + ivec2(1, 1), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y);
}

vec2 octave(vec2 p, vec2 shift) {
  return vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y) + shift;
}

float relief(vec2 t) {
  vec2 p = t * uFrequency;
  vec2 w = vec2(noise(p * 0.42 + uMorph), noise(p * 0.42 - uMorph.yx + vec2(5.2, 1.3)));
  p += w * 0.8;
  float n = noise(p) * 0.55;
  p = octave(p, vec2(7.1, 3.7));
  n += noise(p) * 0.15;
  p = octave(p, vec2(1.9, 8.3));
  n += noise(p) * 0.04;
  float s = log(1.0 + exp(7.0 * (3.0 * n + 0.05))) / 7.0;
  return s * s * 1.4 + 0.1 * n;
}

float swell(vec2 t) {
  float lift = 0.0;
  for (int i = 0; i < ${MAX_PULSES}; i++) {
    vec4 p = uPulses[i];
    if (p.w <= 0.0) continue;
    float x = (length(t - p.xy) - p.z) / (0.28 + p.z * 0.05);
    lift += exp(-x * x) * p.w;
  }
  return lift;
}

vec4 sculpted(vec2 t) {
  return uSculptOn > 0.5 ? textureLod(uSculpt, t / ${SCULPT_SPAN}.0, 0.0) : vec4(0.0);
}

float settle(vec2 world) {
  float depth = dot(vec3(world.x, 0.0, world.y) - uEye, uForward);
  float x = clamp((depth - uNear.x) / max(uNear.y - uNear.x, 1e-3), 0.0, 1.0);
  return mix(uNear.z, 1.0, x * x * x * (x * (x * 6.0 - 15.0) + 10.0));
}
`;

const FIELD = `#version 300 es
${COMMON}
uniform ivec2 uBase;
uniform float uCell;
uniform float uDetail;
layout(location = 0) out vec4 outField;
layout(location = 1) out vec4 outHeight;

void main() {
  vec2 t = vec2(uBase + ivec2(gl_FragCoord.xy)) * uCell;
  vec4 carved = sculpted(t);
  float ring = swell(t);
  float ground = relief(t) + carved.r + ring * 0.16;
  vec2 dp = t * uFrequency * 5.0 + vec2(13.1, 4.7);
  float fine = noise(dp) * 0.6 + noise(octave(dp, vec2(2.3, 6.1))) * 0.3;
  outField = vec4(carved.g, ring, ground, carved.r);
  outHeight = vec4(ground + uDetail * 0.1 * fine, 0.0, 0.0, 1.0);
}`;

const terrainVertex = (baked: boolean) => `#version 300 es
#define BAKED ${baked ? 1 : 0}
${COMMON}
uniform sampler2D uField;
uniform ivec2 uOrigin;
uniform ivec2 uCamCell;
uniform vec2 uCamFrac;
uniform float uCell;
uniform int uStride;
uniform float uHeight;
uniform mat4 uViewProj;
out vec2 vTexel;
out vec2 vTerrain;
out float vDepth;
out float vLift;
out vec3 vNormal;

float ground(vec2 t) {
  return relief(t) + swell(t) * 0.16;
}

void main() {
  ivec2 step = ivec2(gl_VertexID >> 1, gl_InstanceID + (gl_VertexID & 1)) * uStride;
  ivec2 local = uOrigin + step;
  vec2 terrain = vec2(local + uCamCell) * uCell;
  vec2 world = vec2(local) * uCell - uCamFrac;
  float k = settle(world);
#if BAKED
  ivec2 texel = step + 2;
  vec4 c = texelFetch(uField, texel, 0);
  vec4 l = texelFetch(uField, texel - ivec2(1, 0), 0);
  vec4 r = texelFetch(uField, texel + ivec2(1, 0), 0);
  vec4 d = texelFetch(uField, texel - ivec2(0, 1), 0);
  vec4 u = texelFetch(uField, texel + ivec2(0, 1), 0);
  float h = (c.b - c.a) * k + c.a;
  float dx = (l.b - l.a - r.b + r.a) * k + l.a - r.a;
  float dz = (d.b - d.a - u.b + u.a) * k + d.a - u.a;
  vNormal = vec3(dx * uHeight / (2.0 * uCell), 1.0, dz * uHeight / (2.0 * uCell));
  vTexel = vec2(texel) + 0.5;
#else
  float h = ground(terrain) * k;
  float hx = ground(terrain + vec2(0.04, 0.0)) * k;
  float hz = ground(terrain + vec2(0.0, 0.04)) * k;
  vNormal = vec3((h - hx) * uHeight / 0.04, 1.0, (h - hz) * uHeight / 0.04);
  vTexel = vec2(0.0);
#endif
  vec4 clip = uViewProj * vec4(world.x, h * uHeight, world.y, 1.0);
  gl_Position = clip;
  vTerrain = terrain;
  vDepth = clip.w;
  vLift = h * uHeight;
}`;

const terrainFragment = (baked: boolean) => `#version 300 es
#define BAKED ${baked ? 1 : 0}
${COMMON}
uniform sampler2D uField;
uniform highp sampler2D uHeightField;
uniform float uDetail;
uniform float uLines;
uniform float uLineWidth;
uniform float uMajor;
uniform vec3 uColor;
uniform float uBrightness;
uniform vec2 uFade;
uniform vec3 uFocus;
uniform vec4 uHeat;
uniform vec4 uLamp;
uniform vec3 uSun;
uniform float uRefDepth;
uniform float uReveal;
uniform float uOpacity;
uniform float uPixel;
in vec2 vTexel;
in vec2 vTerrain;
in float vDepth;
in float vLift;
in vec3 vNormal;
out vec4 outColor;

float smoother(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
}

float stroke(float dist, float width, float soft, float density, float crowd) {
  float cover = max(0.0, min(min(width, soft), 0.5 * (width + soft) - dist)) / soft;
  return mix(cover, min(width * density, 1.0) * 0.6, crowd);
}

float sampleHeight(vec2 coord, out vec2 slope) {
  vec2 u = coord - 0.5;
  vec2 i = floor(u + 0.5);
  vec2 f = u - i;
  vec3 wx = vec3(0.5 * (0.5 - f.x) * (0.5 - f.x), 0.75 - f.x * f.x, 0.5 * (0.5 + f.x) * (0.5 + f.x));
  vec3 wy = vec3(0.5 * (0.5 - f.y) * (0.5 - f.y), 0.75 - f.y * f.y, 0.5 * (0.5 + f.y) * (0.5 + f.y));
  vec3 dx = vec3(f.x - 0.5, -2.0 * f.x, 0.5 + f.x);
  vec3 dy = vec3(f.y - 0.5, -2.0 * f.y, 0.5 + f.y);
  ivec2 base = ivec2(i) - 1;
  float total = 0.0;
  slope = vec2(0.0);
  for (int y = 0; y < 3; y++) {
    float a = texelFetch(uHeightField, base + ivec2(0, y), 0).r;
    float b = texelFetch(uHeightField, base + ivec2(1, y), 0).r;
    float c = texelFetch(uHeightField, base + ivec2(2, y), 0).r;
    float row = a * wx.x + b * wx.y + c * wx.z;
    total += row * wy[y];
    slope += vec2((a * dx.x + b * dx.y + c * dx.z) * wy[y], row * dy[y]);
  }
  return total;
}

void main() {
#if BAKED
  vec2 ex = dFdx(vTexel);
  vec2 ey = dFdy(vTexel);
  vec2 slope;
  float h = sampleHeight(vTexel, slope);
  vec4 field = texture(uField, vTexel / vec2(textureSize(uField, 0)));
  float trail = field.r;
  float ring = field.g;
  float gx = dot(slope, ex) * uLines;
  float gy = dot(slope, ey) * uLines;
#else
  vec2 dp = vTerrain * uFrequency * 5.0 + vec2(13.1, 4.7);
  float ring = swell(vTerrain);
  float h = relief(vTerrain) + ring * 0.16 + uDetail * 0.1 * (noise(dp) * 0.6 + noise(octave(dp, vec2(2.3, 6.1))) * 0.3);
  float trail = 0.0;
  float gx = dFdx(h) * uLines;
  float gy = dFdy(h) * uLines;
#endif

  float lc = h * uLines + 0.5;
  float density = max(sqrt(gx * gx + gy * gy), 1e-5);
  float dist = abs(fract(lc + 0.5) - 0.5) / density;
  float major = uMajor * (1.0 - step(0.5, mod(floor(lc + 0.5), 5.0)));

  vec2 hd = vTerrain - uHeat.xy;
  float heat = exp(-dot(hd, hd) / (uHeat.z * uHeat.z)) * uHeat.w + trail * 0.6;
  float energy = heat + ring;

  float depth = max(vDepth, 0.01);
  float persp = clamp(sqrt(uRefDepth / depth), 0.6, 1.55);
  float width = uLineWidth * persp * (1.0 + 0.55 * major) * (1.0 + 0.4 * min(energy, 1.5));
  float soft = 1.0 + min(uFocus.y * abs(1.0 - uFocus.x / depth), uFocus.z);
  float crowd = smoothstep(0.3, 0.75, density * max(width, soft));
  float cover = stroke(dist, width, soft, density, crowd);

  vec3 normal = normalize(vNormal);
  float sun = clamp(dot(normal, uSun), 0.0, 1.0);
  vec3 toLamp = uLamp.xyz - vec3(vTerrain.x, vLift, vTerrain.y);
  float lampDistance = length(toLamp);
  float lamp = clamp(dot(normal, toLamp / max(lampDistance, 1e-3)), 0.0, 1.0) * uLamp.w / (1.0 + lampDistance * lampDistance * 0.9);
  float level = mix(0.42, 1.02, smoothstep(0.0, 1.1, h)) * mix(0.35, 1.25, sun * sun) * (1.0 + 0.55 * major);
  level += heat * 1.4 + ring * 3.1 + lamp * 1.2;

  float fade = 1.0 - smoother((depth - uFade.x) / max(uFade.y - uFade.x, 1e-3));
  vec3 light = vec3(cover * level) * fade * uBrightness * uReveal;

  vec3 color = 1.0 - exp(-uColor * light * 1.65);
  float top = max(max(color.r, color.g), color.b);
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color = max(color + dither / 255.0 * step(0.002, top), 0.0);
  outColor = vec4(color, top) * uOpacity;
}`;

const MARKER_VERTEX = `#version 300 es
${COMMON}
uniform ivec2 uOrigin;
uniform ivec2 uCamCell;
uniform vec2 uCamFrac;
uniform float uSpacing;
uniform int uColumns;
uniform float uHeight;
uniform mat4 uViewProj;
uniform vec2 uView;
uniform float uSize;
uniform float uRefDepth;
uniform vec4 uHeat;
uniform float uTime;
uniform float uPixel;
out vec2 vCorner;
out float vSize;
out float vGlow;
out float vFrame;
out float vDepth;

void main() {
  ivec2 local = uOrigin + ivec2(gl_InstanceID % uColumns, gl_InstanceID / uColumns);
  ivec2 id = local + uCamCell;
  vec2 terrain = vec2(id) * uSpacing;
  vec2 world = vec2(local) * uSpacing - uCamFrac;
  float ring = swell(terrain);
  float h = (relief(terrain) + ring * 0.16) * settle(world) + sculpted(terrain).r;
  vec4 clip = uViewProj * vec4(world.x, h * uHeight + 0.05, world.y, 1.0);
  uint seed = lattice(id + ivec2(911, 377));
  float a = float(seed & 1023u) / 1023.0;
  float b = float((seed >> 10u) & 1023u) / 1023.0;
  vec2 hd = terrain - uHeat.xy;
  float heat = exp(-dot(hd, hd) / (uHeat.z * uHeat.z)) * uHeat.w;
  float blink = step(0.92, a) * (0.5 + 0.5 * sin(uTime * (1.4 + b * 2.2) + b * 40.0));
  float size = uSize * clamp(sqrt(uRefDepth / max(clip.w, 0.01)), 0.6, 1.3) * (1.0 + 0.4 * heat + 0.35 * blink);
  float frame = max(smoothstep(0.55, 0.95, blink), smoothstep(0.3, 0.8, heat));
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 offset = corner * (size * (frame > 0.001 ? 2.4 : 1.0) + 1.5);
  clip.xy += offset / uView * 2.0 * clip.w;
  gl_Position = clip;
  vCorner = offset;
  vSize = size;
  vFrame = frame;
  vGlow = 0.45 + 0.35 * b + blink * 0.85 + heat * 1.6 + ring * 3.0;
  vDepth = clip.w;
}`;

const MARKER_FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 uColor;
uniform vec2 uFade;
uniform float uReveal;
uniform float uBrightness;
uniform float uOpacity;
in vec2 vCorner;
in float vSize;
in float vGlow;
in float vFrame;
in float vDepth;
out vec4 outColor;

float smoother(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
}

void main() {
  float cover = clamp(vSize * 0.42 - length(vCorner) + 0.5, 0.0, 1.0);
  float fade = 1.0 - smoother((vDepth - uFade.x) / max(uFade.y - uFade.x, 1e-3));
  float light = cover * vGlow * fade * fade * uReveal * uBrightness;
  vec3 color = 1.0 - exp(-uColor * light * 1.6);
  outColor = vec4(color, max(max(color.r, color.g), color.b)) * uOpacity;
}`;

const FULLSCREEN = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const SCULPT = `#version 300 es
precision highp float;
uniform sampler2D uPrevious;
uniform vec4 uSegment;
uniform vec4 uBrush;
uniform vec4 uBurst;
uniform vec2 uDecay;
out vec4 outColor;

vec2 wrapped(vec2 d) {
  return d - ${SCULPT_SPAN}.0 * floor(d / ${SCULPT_SPAN}.0 + 0.5);
}

void main() {
  vec4 previous = texelFetch(uPrevious, ivec2(gl_FragCoord.xy), 0);
  vec2 t = gl_FragCoord.xy / ${SCULPT_SIZE}.0 * ${SCULPT_SPAN}.0;
  vec2 a = wrapped(t - uSegment.xy);
  vec2 ab = uSegment.zw - uSegment.xy;
  float k = clamp(dot(a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  vec2 d = a - ab * k;
  float g = exp(-dot(d, d) / (uBrush.x * uBrush.x)) * uBrush.w;
  float height = previous.r * uDecay.x;
  height += (uBrush.y - height) * g * uBrush.z;
  float heat = previous.g * uDecay.y;
  heat += (1.0 - heat) * g * uBrush.z;
  vec2 b = wrapped(t - uBurst.xy);
  height += uBurst.w * exp(-dot(b, b) / (uBurst.z * uBurst.z));
  outColor = vec4(height, heat, 0.0, 1.0);
}`;

const DOWNSAMPLE = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTarget;
uniform vec2 uTexel;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec4 color = texture(uSource, uv - uTexel);
  color += texture(uSource, uv + uTexel);
  color += texture(uSource, uv + vec2(uTexel.x, -uTexel.y));
  color += texture(uSource, uv + vec2(-uTexel.x, uTexel.y));
  outColor = min(color * 0.25, vec4(1.0));
}`;

const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTarget;
uniform vec2 uStep;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec4 color = texture(uSource, uv) * 0.181862;
  color += (texture(uSource, uv + uStep * 1.423135) + texture(uSource, uv - uStep * 1.423135)) * 0.284316;
  color += (texture(uSource, uv + uStep * 3.326702) + texture(uSource, uv - uStep * 3.326702)) * 0.106598;
  color += (texture(uSource, uv + uStep * 5.242989) + texture(uSource, uv - uStep * 5.242989)) * 0.018156;
  outColor = color;
}`;

const COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform vec2 uView;
uniform float uGlow;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uView;
  vec4 halo = texture(uBloom0, uv) * 0.5;
  halo += texture(uBloom1, uv) * 0.32;
  halo += texture(uBloom2, uv) * 0.18;
  vec3 color = halo.rgb * uGlow * 1.45;
  color = color / (1.0 + color);
  outColor = vec4(color, max(max(color.r, color.g), color.b));
}`;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const smoother = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

interface Prog {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface Target {
  texture: WebGLTexture | null;
  framebuffer: WebGLFramebuffer | null;
  depth: WebGLRenderbuffer | null;
  width: number;
  height: number;
}

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, source);
  gl.compileShader(s);
  return s;
};

const link = (gl: WebGL2RenderingContext, vs: string, fs: string): Prog | null => {
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  const program = gl.createProgram();
  if (!v || !f || !program) return null;
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.linkProgram(program);
  gl.deleteShader(v);
  gl.deleteShader(f);
  return { program, uniforms: {} };
};

const resolve = (gl: WebGL2RenderingContext, item: Prog) => {
  if (!gl.getProgramParameter(item.program, gl.LINK_STATUS)) return false;
  const total = gl.getProgramParameter(item.program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < total; i++) {
    const info = gl.getActiveUniform(item.program, i);
    if (info) {
      item.uniforms[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(
        item.program,
        info.name
      );
    }
  }
  return true;
};

const lattice = (x: number, y: number) => {
  let h = (Math.imul(x + 1073741824, 2654435761) + Math.imul(y + 1073741824, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 739982445) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 695872825) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};

const cornerVal = (cx: number, cy: number, fx: number, fy: number) => {
  const h = lattice(cx, cy);
  return ((h & 65535) / 32767.5 - 1) * fx + ((h >>> 16) / 32767.5 - 1) * fy;
};

const noise2 = (x: number, y: number) => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = cornerVal(ix, iy, fx, fy);
  const b = cornerVal(ix + 1, iy, fx - 1, fy);
  const d = cornerVal(ix, iy + 1, fx, fy - 1);
  const e = cornerVal(ix + 1, iy + 1, fx - 1, fy - 1);
  const top = a + (b - a) * ux;
  return top + (d + (e - d) * ux - top) * uy;
};

const reliefCpu = (tx: number, tz: number, frequency: number, morphX: number, morphZ: number) => {
  let px = tx * frequency;
  let pz = tz * frequency;
  const wx = noise2(px * 0.42 + morphX, pz * 0.42 + morphZ);
  const wz = noise2(px * 0.42 - morphZ + 5.2, pz * 0.42 - morphX + 1.3);
  px += wx * 0.8;
  pz += wz * 0.8;
  let n = noise2(px, pz) * 0.55;
  const qx = 1.6 * px - 1.2 * pz + 7.1;
  const qz = 1.2 * px + 1.6 * pz + 3.7;
  n += noise2(qx, qz) * 0.15;
  n += noise2(1.6 * qx - 1.2 * qz + 1.9, 1.2 * qx + 1.6 * qz + 8.3) * 0.04;
  const s = Math.log(1 + Math.exp(7 * (3 * n + 0.05))) / 7;
  return s * s * 1.4 + 0.1 * n;
};

const orient = (yaw: number, pitch: number) => {
  const cp = Math.cos(pitch);
  const f = [Math.sin(yaw) * cp, -Math.sin(pitch), Math.cos(yaw) * cp];
  const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const u = [
    f[1] * r[2] - f[2] * r[1],
    f[2] * r[0] - f[0] * r[2],
    f[0] * r[1] - f[1] * r[0]
  ];
  return { f, r, u };
};

const lens = (aspect: number) => clamp(0.4877 / aspect, FOV, 0.6);

const viewProjection = (
  cam: { eye: number[]; f: number[]; r: number[]; u: number[] },
  aspect: number,
  out: Float32Array
) => {
  const { eye, f, r, u } = cam;
  const t = 1 / lens(aspect);
  const nf = 1 / (NEAR - FAR);
  const view = [
    r[0], u[0], -f[0], 0,
    r[1], u[1], -f[1], 0,
    r[2], u[2], -f[2], 0,
    -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]),
    -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]),
    f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2],
    1
  ];
  const proj = [
    t / aspect, 0, 0, 0,
    0, t, 0, 0,
    0, 0, (FAR + NEAR) * nf, -1,
    0, 0, 2 * FAR * NEAR * nf, 0
  ];
  for (let c = 0; c < 4; c++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += proj[k * 4 + row] * view[c * 4 + k];
      out[c * 4 + row] = sum;
    }
  }
  return out;
};

export function initFooterTopography(): void {
  const container = document.getElementById('footer-topography');
  const canvas = document.getElementById('footer-topography-canvas') as HTMLCanvasElement | null;
  if (!container || !canvas) return;

  const perf = getPerfProfile();
  const isFine = !perf.isCoarsePointer && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reduce = perf.reducedMotion;
  const isSmallScreen = () => window.innerWidth < 640;
  const isLowPower = () =>
    isSmallScreen() || perf.isLowPower || softwareGpu;

  // Gracefully use lightweight SVG contours on constrained devices, save-data, or 2G connections
  if (perf.isConstrained || perf.saveData) {
    container.dataset.fallback = 'true';
    return;
  }

  const ac = new AbortController();
  const { signal } = ac;

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: true,
    stencil: false,
    powerPreference: 'default'
  });

  if (!gl) {
    container.dataset.fallback = 'true';
    return;
  }

  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = debugInfo
    ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '')
    : '';
  const softwareGpu = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(rendererName);

  const floatTargets = !!gl.getExtension('EXT_color_buffer_float');
  const terrain = link(gl, terrainVertex(floatTargets), terrainFragment(floatTargets));
  let fieldProgram = floatTargets ? link(gl, FULLSCREEN, FIELD) : null;
  let sculptProgram = floatTargets && isFine && !isSmallScreen() && !softwareGpu
    ? link(gl, FULLSCREEN, SCULPT)
    : null;
  const downProgram = link(gl, FULLSCREEN, DOWNSAMPLE);
  const blurProgram = link(gl, FULLSCREEN, BLUR);
  const compositeProgram = link(gl, FULLSCREEN, COMPOSITE);
  const markerProgram = link(gl, MARKER_VERTEX, MARKER_FRAGMENT);

  if (!terrain || !downProgram || !blurProgram || !compositeProgram || !markerProgram) {
    container.dataset.fallback = 'true';
    return;
  }

  const optional = (item: Prog | null) => {
    if (!item || resolve(gl, item)) return item;
    gl.deleteProgram(item.program);
    return null;
  };
  fieldProgram = optional(fieldProgram);
  sculptProgram = optional(sculptProgram);

  const required = [terrain, downProgram, blurProgram, compositeProgram, markerProgram];
  if (!required.every((item) => resolve(gl, item))) {
    [...required, fieldProgram, sculptProgram].forEach((i) => i && gl.deleteProgram(i.program));
    container.dataset.fallback = 'true';
    return;
  }

  canvas.addEventListener('webglcontextlost', (ev) => ev.preventDefault());

  const vao = gl.createVertexArray();
  const format = floatTargets ? gl.RGBA16F : gl.RGBA8;

  const createTexture = (w: number, h: number, internal: number, wrap: number) => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, internal, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return tex;
  };

  const createTarget = (): Target => ({
    texture: null,
    framebuffer: gl.createFramebuffer(),
    depth: null,
    width: 0,
    height: 0
  });

  const allocate = (target: Target, w: number, h: number, withDepth: boolean) => {
    if (target.texture && target.width === w && target.height === h) return;
    if (target.texture) gl.deleteTexture(target.texture);
    target.texture = createTexture(w, h, format, gl.CLAMP_TO_EDGE);
    target.width = w;
    target.height = h;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    if (withDepth) {
      if (!target.depth) target.depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
    }
  };

  const source = createTarget();
  const levels = Array.from({ length: BLOOM_LEVELS }, () => [createTarget(), createTarget()]);
  const sculpt = sculptProgram
    ? [0, 1].map(() => {
        const texture = createTexture(SCULPT_SIZE, SCULPT_SIZE, gl.RG16F, gl.REPEAT);
        const framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return { texture, framebuffer };
      })
    : null;
  const blank = createTexture(1, 1, gl.RGBA8, gl.REPEAT);
  const field = {
    texture: null as WebGLTexture | null,
    heights: null as WebGLTexture | null,
    framebuffer: gl.createFramebuffer(),
    width: 0,
    height: 0
  };
  let sculptIndex = 0;

  const reserveField = (w: number, h: number) => {
    if (field.texture && w <= field.width && h <= field.height) return;
    if (field.texture) gl.deleteTexture(field.texture);
    if (field.heights) gl.deleteTexture(field.heights);
    field.width = Math.max(w, Math.ceil(field.width * 1.25), 64);
    field.height = Math.max(h, Math.ceil(field.height * 1.25), 64);
    field.texture = createTexture(field.width, field.height, gl.RGBA16F, gl.CLAMP_TO_EDGE);
    field.heights = createTexture(field.width, field.height, gl.R32F, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, field.heights);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, field.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, field.texture, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, field.heights, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  };

  const bind = (unit: number, tex: WebGLTexture | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  };

  const matrix = new Float32Array(16);
  const pulseData = new Float32Array(MAX_PULSES * 4);
  const pulses: Array<{ x: number; z: number; age: number }> = [];
  const pointer = { x: 0, y: 0, inside: false };
  const view = { width: 1, height: 1, ratio: 1, cell: 0.06, cellDirty: true };
  const quality = { level: 0, acc: 0, frames: 0, lastSample: 0 };

  const darkColor = new Float32Array([0.97, 0.97, 0.98]); // pure white / soft pearl

  const state = {
    intro: reduce ? 1 : 0.72,
    rise: 1,
    travelX: 0,
    travelZ: 0,
    morph: 0,
    yaw: 0,
    pitch: 0,
    yawVel: 0,
    pitchVel: 0,
    presence: 0,
    focus: ORBIT,
    hit: null as { x: number; y: number; z: number; depth: number } | null,
    brushFrom: null as { x: number; z: number } | null,
    sculptLife: 0,
    clock: 0,
    dockEnergy: 0,
    dockTarget: 0
  };
  state.rise = smoother(state.intro);

  let raf = 0;
  let last = 0;
  let visible = false;
  let quiet = 0;
  let frameIndex = 0;
  let pointerMoved = false;

  const params = () => {
    const mobile = isSmallScreen();
    const lowPower = isLowPower();
    const lite = quality.level > 0;
    return {
      tilt: mobile ? 25 : 27,
      elevation: mobile ? 0.85 : 0.96,
      foreground: 0.16,
      scale: mobile ? 1.15 : 1.05,
      detail: lowPower ? 0.25 : 0.34,
      lineCount: mobile ? 12 : lite ? 14 : 17,
      lineWidth: mobile ? 1.05 : 1.08,
      fog: mobile ? 0.45 : 0.4,
      speed: 0.14,
      morph: 0.13,
      // Skip the bloom FBO pipeline on mobile, low-core and software-rendered hardware
      glow: lowPower || lite ? 0 : 0.5,
      maxCells: mobile ? 36000 : lowPower ? 46000 : lite ? 52000 : 78000,
      dprCap: lowPower || lite || window.innerWidth < 1024 ? 1 : Math.min(perf.dprCap, 1.25),
      minFrameMs: lowPower || lite ? 33 : 0 // ~30fps atmospheric cap on mobile/low-core devices
    };
  };

  const getCamera = (s: ReturnType<typeof params>) => {
    const pitch = Math.min((s.tilt * Math.PI) / 180 + state.pitch, Math.PI / 2 - 1e-4);
    const frame = orient(state.yaw, pitch);
    const lift = s.elevation * HEIGHT * state.rise * 0.18;
    const clearance = s.elevation * HEIGHT * state.rise * 1.25 + 0.9;
    const distance = Math.max(ORBIT, (clearance - lift) / Math.sin(pitch));
    return {
      ...frame,
      distance,
      eye: [-frame.f[0] * distance, lift - frame.f[1] * distance, -frame.f[2] * distance]
    };
  };

  const rayDir = (cam: ReturnType<typeof getCamera>, nx: number, ny: number) => {
    const aspect = view.width / view.height;
    const t = lens(aspect);
    const d = [0, 1, 2].map((i) => cam.f[i] + cam.r[i] * nx * t * aspect + cam.u[i] * ny * t);
    const len = Math.hypot(d[0], d[1], d[2]);
    return d.map((v) => v / len);
  };

  const along = (cam: ReturnType<typeof getCamera>, d: number[]) =>
    d[0] * cam.f[0] + d[1] * cam.f[1] + d[2] * cam.f[2];

  const groundDepth = (cam: ReturnType<typeof getCamera>, ny: number) => {
    const d = rayDir(cam, 0, ny);
    if (d[1] > -1e-3) return Infinity;
    return (cam.eye[1] / -d[1]) * along(cam, d);
  };

  const nearRange = (cam: ReturnType<typeof getCamera>, s: ReturnType<typeof params>) => [
    groundDepth(cam, -1) * 0.9,
    cam.distance,
    s.foreground
  ];

  const settleAt = (cam: ReturnType<typeof getCamera>, near: number[], x: number, z: number) => {
    const depth = (x - cam.eye[0]) * cam.f[0] - cam.eye[1] * cam.f[1] + (z - cam.eye[2]) * cam.f[2];
    return near[2] + (1 - near[2]) * smoother((depth - near[0]) / Math.max(near[1] - near[0], 1e-3));
  };

  const pick = (cam: ReturnType<typeof getCamera>, s: ReturnType<typeof params>, nx: number, ny: number) => {
    const d = rayDir(cam, nx, ny);
    const height = s.elevation * HEIGHT * state.rise;
    const frequency = FREQUENCY / s.scale;
    const near = nearRange(cam, s);
    const above = (distance: number) => {
      const x = cam.eye[0] + d[0] * distance;
      const z = cam.eye[2] + d[2] * distance;
      const g = reliefCpu(state.travelX + x, state.travelZ + z, frequency, state.morph * 0.37, state.morph * 0.23);
      return cam.eye[1] + d[1] * distance - g * height * settleAt(cam, near, x, z);
    };
    let distance = NEAR;
    let gap = above(distance);
    for (let i = 0; i < MAX_PICK_STEPS && distance < FAR * 0.5; i++) {
      const next = distance + Math.max(0.03, gap * 0.45);
      const val = above(next);
      if (val < 0) {
        let lo = distance;
        let hi = next;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) * 0.5;
          if (above(mid) < 0) hi = mid;
          else lo = mid;
        }
        return {
          x: state.travelX + cam.eye[0] + d[0] * hi,
          y: cam.eye[1] + d[1] * hi,
          z: state.travelZ + cam.eye[2] + d[2] * hi,
          depth: hi * along(cam, d)
        };
      }
      distance = next;
      gap = val;
    }
    return null;
  };

  const footprint = (cam: ReturnType<typeof getCamera>, s: ReturnType<typeof params>, fadeEnd: number) => {
    const ceiling = s.elevation * HEIGHT * state.rise * 1.7 + 0.65;
    const box = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, near: Infinity };
    const add = (d: number[], distance: number) => {
      const x = cam.eye[0] + d[0] * distance;
      const z = cam.eye[2] + d[2] * distance;
      box.minX = Math.min(box.minX, x);
      box.maxX = Math.max(box.maxX, x);
      box.minZ = Math.min(box.minZ, z);
      box.maxZ = Math.max(box.maxZ, z);
    };
    for (const nx of [-1.08, 0, 1.08]) {
      for (const ny of [-1.08, 1.08]) {
        const d = rayDir(cam, nx, ny);
        const fwd = Math.max(along(cam, d), 1e-3);
        let near = NEAR;
        let far = (fadeEnd * 1.05) / fwd;
        if (d[1] < -1e-4) {
          near = Math.max(NEAR, (cam.eye[1] - ceiling) / -d[1]);
          far = Math.min(far, cam.eye[1] / -d[1]);
        }
        near = Math.min(near, far);
        add(d, near);
        add(d, far);
        box.near = Math.min(box.near, near * fwd);
      }
    }
    return box;
  };

  const grid = (box: ReturnType<typeof footprint>, cell: number, maxCells: number) => {
    const camX = Math.floor(state.travelX / cell);
    const camZ = Math.floor(state.travelZ / cell);
    const fracX = state.travelX - camX * cell;
    const fracZ = state.travelZ - camZ * cell;
    const k0 = Math.floor((box.minX + fracX) / cell) - 2;
    const m0 = Math.floor((box.minZ + fracZ) / cell) - 2;
    const columns = clamp(Math.ceil((box.maxX + fracX) / cell) + 2 - k0, 1, 2400);
    const rows = clamp(Math.ceil((box.maxZ + fracZ) / cell) + 2 - m0, 1, Math.floor((maxCells * 1.5) / columns));
    return { cell, camX, camZ, fracX, fracZ, k0, m0, columns, rows };
  };

  const render = () => {
    const s = params();
    const color = darkColor;
    const cam = getCamera(s);
    viewProjection(cam, view.width / view.height, matrix);

    const bottom = groundDepth(cam, -1);
    const top = Math.min(groundDepth(cam, 1), cam.distance * 3.2);
    const horizon = Math.max(top, bottom * 1.6, cam.distance * 1.4);
    const fadeEnd = horizon + (bottom * 1.8 - horizon) * s.fog;
    const fadeStart = fadeEnd * 0.7 + (bottom * 0.7 - fadeEnd * 0.7) * s.fog;
    const box = footprint(cam, s, fadeEnd);

    if (view.cellDirty) {
      view.cellDirty = false;
      const focal = (view.height * view.ratio * 0.5) / lens(view.width / view.height);
      let cell = clamp((15 * Math.max(box.near, 0.5)) / focal, 0.03, 0.4);
      const cells = ((box.maxX - box.minX) * (box.maxZ - box.minZ)) / (cell * cell);
      if (cells > s.maxCells) cell *= Math.sqrt(cells / s.maxCells);
      view.cell = cell;
    }

    const height = s.elevation * HEIGHT * state.rise;
    const layout = grid(box, view.cell, s.maxCells);
    const near = nearRange(cam, s);
    const dots = grid(box, MARKER_SPACING, s.maxCells);
    const touch = state.hit && isFine ? state.presence : 0;
    const heatStrength = touch * 0.65;
    const reveal = smoother(state.intro / 0.35);
    const hitX = state.hit ? state.hit.x : 0;
    const hitZ = state.hit ? state.hit.z : 0;
    const brightness = 0.88 + state.dockEnergy * 0.42;
    const opacity = 0.92;

    pulseData.fill(0);
    pulses.forEach((p, i) => {
      pulseData.set([p.x, p.z, p.age * 4.5, Math.exp(-p.age * 0.95) * smoother(p.age / 0.08)], i * 4);
    });

    gl.bindVertexArray(vao);
    if (fieldProgram) {
      const fw = layout.columns + 7;
      const fh = layout.rows + 7;
      reserveField(fw, fh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, field.framebuffer);
      gl.viewport(0, 0, fw, fh);
      gl.useProgram(fieldProgram.program);
      const f = fieldProgram.uniforms;
      bind(0, sculpt ? sculpt[sculptIndex].texture : blank);
      gl.uniform1i(f.uSculpt, 0);
      gl.uniform1f(f.uSculptOn, sculpt ? 1 : 0);
      gl.uniform1f(f.uFrequency, FREQUENCY / s.scale);
      gl.uniform2f(f.uMorph, state.morph * 0.37, state.morph * 0.23);
      gl.uniform4fv(f.uPulses, pulseData);
      gl.uniform2i(f.uBase, layout.k0 - 2 + layout.camX, layout.m0 - 2 + layout.camZ);
      gl.uniform1f(f.uCell, layout.cell);
      gl.uniform1f(f.uDetail, s.detail);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    const drawTerrain = (pixel: number, w: number, h: number, stride: number) => {
      gl.viewport(0, 0, w, h);
      gl.useProgram(terrain.program);
      const u = terrain.uniforms;
      bind(0, fieldProgram ? field.texture : blank);
      gl.uniform1i(u.uField, 0);
      bind(1, fieldProgram ? field.heights : blank);
      gl.uniform1i(u.uHeightField, 1);
      gl.uniform1f(u.uFrequency, FREQUENCY / s.scale);
      gl.uniform2f(u.uMorph, state.morph * 0.37, state.morph * 0.23);
      gl.uniform4fv(u.uPulses, pulseData);
      gl.uniform2i(u.uOrigin, layout.k0, layout.m0);
      gl.uniform2i(u.uCamCell, layout.camX, layout.camZ);
      gl.uniform2f(u.uCamFrac, layout.fracX, layout.fracZ);
      gl.uniform1f(u.uCell, layout.cell);
      gl.uniform1i(u.uStride, stride);
      gl.uniform1f(u.uHeight, height);
      gl.uniform3fv(u.uEye, cam.eye);
      gl.uniform3fv(u.uForward, cam.f);
      gl.uniform3fv(u.uNear, near);
      gl.uniform1f(u.uRefDepth, cam.distance);
      gl.uniformMatrix4fv(u.uViewProj, false, matrix);
      gl.uniform1f(u.uDetail, s.detail);
      gl.uniform1f(u.uLines, s.lineCount);
      gl.uniform1f(u.uLineWidth, s.lineWidth * pixel);
      gl.uniform1f(u.uMajor, 1);
      gl.uniform3fv(u.uColor, color);
      gl.uniform1f(u.uBrightness, brightness);
      gl.uniform2f(u.uFade, fadeStart, fadeEnd);
      gl.uniform3f(u.uFocus, state.focus, 0.25 * view.height * 0.015 * pixel, view.height * 0.03 * pixel);
      gl.uniform4f(u.uHeat, hitX, hitZ, 0.9, heatStrength);
      gl.uniform4f(u.uLamp, hitX, state.hit ? state.hit.y + 1.4 : 0, hitZ, heatStrength);
      gl.uniform3fv(u.uSun, SUN);
      gl.uniform1f(u.uReveal, reveal);
      gl.uniform1f(u.uOpacity, opacity);
      gl.uniform1f(u.uPixel, pixel);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawArraysInstanced(
        gl.TRIANGLE_STRIP,
        0,
        2 * (Math.ceil(layout.columns / stride) + 1),
        Math.ceil(layout.rows / stride)
      );

      // Subtle monochrome survey dots on peaks
      gl.useProgram(markerProgram.program);
      const m = markerProgram.uniforms;
      bind(2, sculpt ? sculpt[sculptIndex].texture : blank);
      gl.uniform1i(m.uSculpt, 2);
      gl.uniform1f(m.uSculptOn, sculpt ? 1 : 0);
      gl.uniform1f(m.uFrequency, FREQUENCY / s.scale);
      gl.uniform2f(m.uMorph, state.morph * 0.37, state.morph * 0.23);
      gl.uniform4fv(m.uPulses, pulseData);
      gl.uniform3fv(m.uEye, cam.eye);
      gl.uniform3fv(m.uForward, cam.f);
      gl.uniform3fv(m.uNear, near);
      gl.uniform2i(m.uOrigin, dots.k0, dots.m0);
      gl.uniform2i(m.uCamCell, dots.camX, dots.camZ);
      gl.uniform2f(m.uCamFrac, dots.fracX, dots.fracZ);
      gl.uniform1f(m.uSpacing, dots.cell);
      gl.uniform1i(m.uColumns, dots.columns + 1);
      gl.uniform1f(m.uHeight, height);
      gl.uniformMatrix4fv(m.uViewProj, false, matrix);
      gl.uniform2f(m.uView, w, h);
      gl.uniform1f(m.uSize, 3.6 * pixel);
      gl.uniform1f(m.uRefDepth, cam.distance);
      gl.uniform4f(m.uHeat, hitX, hitZ, 1.2, heatStrength);
      gl.uniform1f(m.uTime, state.clock);
      gl.uniform1f(m.uPixel, pixel);
      gl.uniform3fv(m.uColor, color);
      gl.uniform2f(m.uFade, fadeStart, fadeEnd);
      gl.uniform1f(m.uReveal, reveal);
      gl.uniform1f(m.uBrightness, brightness);
      gl.uniform1f(m.uOpacity, opacity);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, (dots.columns + 1) * (dots.rows + 1));
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.disable(gl.DEPTH_TEST);
    };

    const bloomActive = s.glow > 0.01;
    if (bloomActive) {
      const bw = Math.max(1, Math.round(view.width / 3));
      const bh = Math.max(1, Math.round(view.height / 3));
      allocate(source, bw, bh, true);
      levels.forEach((pair, idx) => {
        const lw = Math.max(1, Math.round(view.width / 2 ** (idx + 2)));
        const lh = Math.max(1, Math.round(view.height / 2 ** (idx + 2)));
        allocate(pair[0], lw, lh, false);
        allocate(pair[1], lw, lh, false);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
      drawTerrain(0.5, bw, bh, 2);
      let from = source;
      levels.forEach(([front, back]) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, front.framebuffer);
        gl.viewport(0, 0, front.width, front.height);
        gl.useProgram(downProgram.program);
        bind(0, from.texture);
        gl.uniform1i(downProgram.uniforms.uSource, 0);
        gl.uniform2f(downProgram.uniforms.uTarget, front.width, front.height);
        gl.uniform2f(downProgram.uniforms.uTexel, 1 / from.width, 1 / from.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.useProgram(blurProgram.program);
        gl.uniform1i(blurProgram.uniforms.uSource, 0);
        gl.uniform2f(blurProgram.uniforms.uTarget, back.width, back.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, back.framebuffer);
        bind(0, front.texture);
        gl.uniform2f(blurProgram.uniforms.uStep, 1 / front.width, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, front.framebuffer);
        bind(0, back.texture);
        gl.uniform2f(blurProgram.uniforms.uStep, 0, 1 / back.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        from = front;
      });
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    drawTerrain(view.ratio, canvas.width, canvas.height, 1);

    if (bloomActive) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(compositeProgram.program);
      const c = compositeProgram.uniforms;
      levels.forEach(([front], idx) => {
        bind(idx, front.texture);
        gl.uniform1i(c[`uBloom${idx}`], idx);
      });
      gl.uniform2f(c.uView, canvas.width, canvas.height);
      gl.uniform1f(c.uGlow, (s.glow + state.dockEnergy * 0.25) * reveal);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
    }
    for (let unit = BLOOM_LEVELS; unit >= 0; unit--) bind(unit, null);
  };

  const updateSculpt = (dt: number) => {
    if (!sculpt || !sculptProgram) return false;
    const brush = isFine && state.presence > 0.001 ? state.hit : null;
    if (!brush && state.sculptLife <= 0) return false;
    const from = state.brushFrom || brush;
    const read = sculpt[sculptIndex];
    const write = sculpt[1 - sculptIndex];
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.framebuffer);
    gl.viewport(0, 0, SCULPT_SIZE, SCULPT_SIZE);
    gl.useProgram(sculptProgram.program);
    const u = sculptProgram.uniforms;
    bind(0, read.texture);
    gl.uniform1i(u.uPrevious, 0);
    if (brush && from) gl.uniform4f(u.uSegment, from.x, from.z, brush.x, brush.z);
    else gl.uniform4f(u.uSegment, 0, 0, 0, 0);
    gl.uniform4f(u.uBrush, 1.1, 0.55, 1 - Math.exp(-dt * 7), brush ? state.presence : 0);
    gl.uniform4f(u.uBurst, 0, 0, 1, 0);
    const tau = 0.55;
    gl.uniform2f(u.uDecay, Math.exp(-dt / tau), Math.exp(-dt / 0.7));
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    sculptIndex = 1 - sculptIndex;
    state.brushFrom = brush ? { x: brush.x, z: brush.z } : null;
    if (brush) state.sculptLife = tau * 6;
    else state.sculptLife -= dt;
    return true;
  };

  const spawnPulse = (x: number, z: number) => {
    if (pulses.length >= MAX_PULSES) pulses.shift();
    pulses.push({ x, z, age: 0 });
    wake();
  };

  const resize = () => {
    const s = params();
    view.width = Math.max(1, container.clientWidth);
    view.height = Math.max(1, container.clientHeight);
    view.ratio = Math.min(window.devicePixelRatio || 1, s.dprCap);
    canvas.width = Math.max(1, Math.round(view.width * view.ratio));
    canvas.height = Math.max(1, Math.round(view.height * view.ratio));
    view.cellDirty = true;
    render();
    wake();
  };

  const frame = (now: number) => {
    raf = 0;
    if (!visible || document.hidden) return;

    // Adaptive quality: step down once if the live frame interval stays slow
    if (!reduce && quality.frames < 36) {
      if (quality.lastSample > 0) {
        const gap = now - quality.lastSample;
        if (gap > 0 && gap < 80) {
          quality.acc += gap;
        }
        quality.frames += 1;
        if (quality.frames >= 36) {
          const avg = quality.acc / 35;
          quality.acc = 0;
          if (avg > 26 && quality.level === 0) {
            quality.level = 1;
            container.dataset.terrainPerf = 'lite';
            resize();
            return;
          }
          quality.frames = 36;
        }
      }
      quality.lastSample = now;
    }

    const s = params();
    if (s.minFrameMs > 0 && last > 0 && now - last < s.minFrameMs) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = last ? clamp((now - last) / 1000, 0, 1 / 20) : 1 / 60;
    last = now;
    frameIndex += 1;

    if (reduce) state.intro = 1;
    else if (state.intro < 1) state.intro = Math.min(1, state.intro + dt / INTRO_SECONDS);
    state.rise = smoother(state.intro);
    state.clock += dt;

    if (!reduce) {
      state.travelZ += s.speed * 0.78 * dt;
      state.morph += s.morph * 0.12 * dt;
    }

    state.dockEnergy += (state.dockTarget - state.dockEnergy) * (1 - Math.exp(-dt * 2.4));

    const engaged = pointer.inside && isFine;
    state.presence += ((engaged ? 1 : 0) - state.presence) * (1 - Math.exp(-dt / (engaged ? 0.18 : 0.45)));

    const nx = (pointer.x / view.width) * 2 - 1;
    const ny = 1 - (pointer.y / view.height) * 2;
    const lean = reduce || !engaged ? 0 : 0.4;
    const targetYaw = nx * lean * 0.08;
    const targetPitch = -ny * lean * 0.04;
    state.yawVel += (38 * (targetYaw - state.yaw) - 11 * state.yawVel) * dt;
    state.pitchVel += (38 * (targetPitch - state.pitch) - 11 * state.pitchVel) * dt;
    state.yaw += state.yawVel * dt;
    state.pitch += state.pitchVel * dt;

    const cam = getCamera(s);
    const slowGpu = quality.level > 0 || isLowPower();
    const pickStride = slowGpu ? 3 : 2;
    if (engaged) {
      if (!state.hit || (pointerMoved && !slowGpu) || frameIndex % pickStride === 0) {
        state.hit = pick(cam, s, nx, ny);
        pointerMoved = false;
      }
      if (state.hit && state.brushFrom) {
        if (Math.hypot(state.hit.x - state.brushFrom.x, state.hit.z - state.brushFrom.z) > 3) {
          state.brushFrom = null;
        }
      }
    } else if (state.presence < 0.002) {
      state.hit = null;
      state.brushFrom = null;
    }

    const focusTarget = state.hit ? state.hit.depth : cam.distance;
    state.focus += (focusTarget - state.focus) * (1 - Math.exp(-dt / 0.35));

    for (let i = pulses.length - 1; i >= 0; i--) {
      pulses[i].age += dt;
      if (pulses[i].age > 4.2) pulses.splice(i, 1);
    }

    const sculpting = updateSculpt(dt);
    render();

    const busy =
      !reduce ||
      state.intro < 1 ||
      pulses.length > 0 ||
      sculpting ||
      Math.abs(state.dockTarget - state.dockEnergy) > 0.005 ||
      (state.presence > 0.001 && state.presence < 0.999);
    quiet = busy ? 0 : quiet + dt;
    if (quiet < 0.5) raf = requestAnimationFrame(frame);
  };

  function wake() {
    quiet = 0;
    if (!raf && visible && !document.hidden) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  const locate = (ev: PointerEvent) => {
    const rect = container.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    return { x, y, inside: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height };
  };

  window.addEventListener(
    'pointermove',
    (ev) => {
      if (!visible || ev.pointerType === 'touch') return;
      const { x, y, inside } = locate(ev);
      const was = pointer.inside;
      pointer.inside = inside;
      if (inside) {
        pointer.x = x;
        pointer.y = y;
        pointerMoved = true;
      }
      if (inside || was) wake();
    },
    { passive: true, signal }
  );

  window.addEventListener(
    'pointerdown',
    (ev) => {
      if (!visible) return;
      const target = ev.target as HTMLElement | null;
      if (target?.closest('a, button')) return;
      const { x, y, inside } = locate(ev);
      if (!inside) return;
      const s = params();
      const hit = pick(getCamera(s), s, (x / view.width) * 2 - 1, 1 - (y / view.height) * 2);
      if (hit) spawnPulse(hit.x, hit.z);
    },
    { passive: true, signal }
  );

  // Creative handoff listeners from the scroll-driven zig-zag line
  window.addEventListener('portfolio:terrain-pulse', () => {
    const s = params();
    const hit = pick(getCamera(s), s, 0, -0.05);
    if (hit) spawnPulse(hit.x, hit.z);
    else spawnPulse(state.travelX, state.travelZ + 1.8);
    state.dockTarget = 1;
    state.dockEnergy = Math.max(state.dockEnergy, 0.72);
    wake();
  }, { signal });

  window.addEventListener('portfolio:terrain-dock', (ev) => {
    const docked = Boolean((ev as CustomEvent<{ docked?: boolean }>).detail?.docked);
    state.dockTarget = docked ? 0.55 : 0;
    wake();
  }, { signal });

  const ro = new ResizeObserver(resize);
  ro.observe(container);

  const io = new IntersectionObserver(
    (entries) => {
      visible = entries.some((e) => e.isIntersecting);
      if (visible) {
        render();
        wake();
      } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    { threshold: 0 }
  );
  io.observe(container);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && visible) wake();
    else if (document.hidden && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }, { signal });

  window.addEventListener('pagehide', () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    ro.disconnect();
    io.disconnect();
    ac.abort();
  }, { once: true });

  resize();
}
