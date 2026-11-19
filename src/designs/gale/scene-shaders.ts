// GLSL for the Gale scene (three.js ShaderMaterial conventions: three injects precision,
// matrices, `position` / `uv`, and maps texture2D / gl_FragColor on WebGL2).
//
// Coordinates: streaks and scraps are laid out in a screen-normalised plane where y = +-1 is
// the top / bottom of the screen and x = +-aspect its sides, then pushed out to their depth
// (world = p * (10 - z) * tan(fov/2)). That keeps every instance on screen (no wasted
// off-screen streaks) while camera parallax still separates the depth layers.

/** Flow field shared by streaks and scraps. Every page's look is a blend of these terms. */
const FLOW = /* glsl */ `
uniform float uAngle;     // base wind direction (radians, CCW from +x)
uniform float uCross;     // extra angle for the second current (crosswind)
uniform float uSplit;     // slope at which the two currents approach before merging
uniform float uConverge;  // 0..1 currents squeeze together past the centre
uniform float uVortex;    // 0..1 blend from straight flow to a spiral
uniform float uTurns;     // spiral turns over a streak's life
uniform vec2 uVortexC;    // spiral centre (normalised plane)
uniform float uVortexR;   // spiral inner radius
uniform float uR;         // half extent of the lanes (covers the screen at any angle)
uniform float uL;         // length of the flow before wrapping
uniform float uAspect;
uniform float uTanHalf;
uniform float uGust;      // beat gust strength / front (ndc x)
uniform float uGustPos;
uniform float uRGust;     // route-change gust strength / front (ndc x)
uniform float uRGustPos;
uniform float uPulse;
uniform float uBeatK;

vec2 flowPos(float s, float a, float lane, float sgn, float hs) {
  float th = uAngle + step(0.0, sgn) * uCross;
  float conv = mix(1.0, 0.45 * (0.35 + 0.65 * smoothstep(0.0, 1.8, -s)), uConverge);
  float acr = a * conv + sgn * uSplit * 0.5 * (sqrt(s * s + 0.09) - s);
  vec2 dir = vec2(cos(th), sin(th));
  vec2 lin = dir * s + vec2(-dir.y, dir.x) * acr;
  float u = clamp(s / uL + 0.5, 0.0001, 1.0);
  float r = mix(uR * 1.2, uVortexR + 0.2 * hs, pow(u, 0.75)) * (1.0 - uPulse * uBeatK * 0.04);
  float ph = lane * 3.14159265 + hs * 0.6 + u * uTurns * 6.2831853;
  vec2 sp = uVortexC + vec2(cos(ph), sin(ph) * 0.85) * r;
  return mix(lin, sp, uVortex);
}

float gustAt(float ndcx) {
  float d1 = (ndcx - uGustPos) / 0.35;
  float d2 = (ndcx - uRGustPos) / 0.6;
  return uGust * exp(-d1 * d1) + uRGust * 1.6 * exp(-d2 * d2);
}

vec3 toWorld(vec2 p, float z) { return vec3(p * ((10.0 - z) * uTanHalf), z); }
`;

/** Full-screen pass that writes clip-space directly (used for the sky and its upscale blit). */
export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** Sky: gradient + clouds from a baked tileable noise texture (2 fetches, no per-pixel fbm),
 *  a soft light band along the wind and an optional glow behind the now-playing cover.
 *  Rendered into a small render target every few frames. */
export const SKY_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uNoise;
uniform float uAspect;
uniform vec2 uDrift;
uniform float uGust;
uniform float uBand;
uniform float uBandAngle;
uniform float uGlow;
uniform vec2 uGlowPos;
uniform float uCloud;
void main() {
  vec2 uv = vUv;
  vec3 deep = vec3(0.027, 0.071, 0.110);
  vec3 slate = vec3(0.051, 0.133, 0.200);
  vec3 sky = vec3(0.75, 0.91, 1.0);
  float g = clamp(uv.y * 0.75 + uv.x * 0.35, 0.0, 1.0);
  vec3 col = mix(deep, slate, g);
  vec2 p = vec2(uv.x * uAspect, uv.y) * 0.5;
  vec4 n1 = texture2D(uNoise, p * 0.9 - uDrift);
  vec4 n2 = texture2D(uNoise, p * 1.9 - uDrift * 1.6 + (n1.gb - 0.5) * 0.25);
  float c = n1.r * 0.55 + n2.r * 0.45;
  float cloud = smoothstep(0.5, 0.9, c) * (0.3 + 0.7 * g) * uCloud;
  col += sky * cloud * 0.09;
  vec2 q = vec2((uv.x - 0.5) * uAspect, uv.y - 0.5);
  vec2 bn = vec2(-sin(uBandAngle), cos(uBandAngle));
  float d = dot(q, bn) - 0.1;
  col += vec3(0.5, 0.84, 0.88) * exp(-d * d * 26.0) * (0.045 * uBand + uGust * 0.035);
  vec2 gq = q - uGlowPos;
  col += vec3(0.6, 0.88, 0.95) * exp(-dot(gq, gq) * 6.0) * 0.07 * uGlow;
  vec2 v = uv - 0.5;
  col *= 1.0 - dot(v, v) * 0.7;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Upscales the low-res sky to the canvas, with a 1/255 dither against banding. */
export const BLIT_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tSky;
void main() {
  vec3 c = texture2D(tSky, vUv).rgb;
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}
`;

export const STREAK_VERT = /* glsl */ `
${FLOW}
attribute vec4 aSeed;   // phase, lane (-1..1), depth (0 far..1 near), current (-1 / +1)
attribute vec4 aParams; // speed, length, width, brightness
attribute vec4 aMisc;   // tint, isBar, density rank, hash
uniform float uTravel;
uniform float uStretch;
uniform float uLen;
uniform float uWidth;
uniform float uAlpha;
uniform float uDensity;
uniform float uBars;
uniform float uBarTime;
uniform float uLayers;
uniform float uTintK;
uniform float uPx;      // one device pixel in normalised units
varying float vAlpha;
varying float vTint;
varying vec2 vUv;

float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }

void main() {
  vUv = uv;
  float depth = aSeed.z;
  float dl = mix(depth, (floor(depth * 2.999) + 0.5) / 3.0, uLayers);
  float sizeK = mix(0.55, 1.5, dl);
  float lane = aSeed.y;
  float sgn = aSeed.w;
  float hs = aMisc.w;
  float isBar = aMisc.y * uBars;

  float a = lane * uR * mix(1.0, 0.55, uConverge);
  float col = floor(a / 0.3);
  float cen = (col + 0.5) * 0.3;
  a = mix(a, cen + (a - cen) * 0.15, isBar);

  float sHead = (fract(aSeed.x + uTravel * aParams.x / uL) - 0.5) * uL;
  vec2 head = flowPos(sHead, a, lane, sgn, hs);
  float G = gustAt(head.x / uAspect);

  // stats: bar lanes only glow up to a stepped height that re-steps every few seconds
  float k = floor(uBarTime);
  float hA = -0.65 + floor(h11(col * 7.31 + k) * 5.0) * 0.36;
  float hB = -0.65 + floor(h11(col * 7.31 + k + 1.0) * 5.0) * 0.36;
  float hBar = mix(hA, hB, smoothstep(0.8, 1.0, fract(uBarTime)));
  float barA = (1.0 - smoothstep(hBar - 0.06, hBar + 0.06, sHead)) * 2.6;
  float barF = mix(1.0 - uBars * 0.4, barA, isBar);

  float edge = 1.0 - smoothstep(uL * 0.5 - 0.45, uL * 0.5, abs(sHead));
  float vis = 1.0 - smoothstep(uDensity - 0.06, uDensity, aMisc.z);
  float alpha = aParams.w * mix(0.35, 1.0, dl) * uAlpha * edge * vis * barF * (1.0 + G * 2.2 + uPulse * uBeatK);
  if (alpha < 0.002) {
    // hidden streak: collapse it outside the clip volume so it costs no fill
    vAlpha = 0.0;
    vTint = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float len = aParams.y * sizeK * uLen * uStretch * (1.0 + G * 1.6);
  float sv = sHead + position.x * len;
  vec2 p = flowPos(sv, a, lane, sgn, hs);
  vec2 t = p - flowPos(sv - 0.03, a, lane, sgn, hs);
  t = t / max(length(t), 0.00001);
  vec2 n = vec2(-t.y, t.x);
  float w = aParams.z * sizeK * uWidth * (1.0 + G * 0.8);
  float wDraw = max(w, uPx * 1.4); // never thinner than ~1.4px: feather alpha instead (no MSAA)
  p += n * (position.y * wDraw) + t * (G * 0.06);
  float z = mix(-30.0, 3.0, depth);
  vAlpha = alpha * (w / wDraw);
  vTint = clamp(aMisc.x * uTintK + G, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(toWorld(p, z), 1.0);
}
`;

export const STREAK_FRAG = /* glsl */ `
varying float vAlpha;
varying float vTint;
varying vec2 vUv;
void main() {
  float along = vUv.x * sqrt(vUv.x);         // tail fades in toward the bright head
  float across = 1.0 - abs(vUv.y * 2.0 - 1.0); // feathered edges stand in for MSAA
  vec3 col = mix(vec3(0.50, 0.84, 0.88), vec3(0.92, 0.98, 1.0), vTint * vUv.x);
  gl_FragColor = vec4(col, vAlpha * along * across);
}
`;

/** Paper scraps, leaves and glyph flakes, fully animated on the GPU from per-instance seeds. */
export const FLAKE_VERT = /* glsl */ `
${FLOW}
attribute vec4 aSeed;  // phase, lane, depth, current
attribute vec4 aSpin;  // spin axis xyz, spin rate
attribute vec4 aMisc;  // flutter phase, flutter freq, scale, kind (0 paper, 1 leaf, 2 glyph)
attribute vec4 aLook;  // glyph index, colour index, speed factor, hash
uniform float uTravel;
uniform float uSpinT;
uniform float uTime;
uniform float uFlutter;
uniform float uScrapAmt;
uniform float uGlyphAmt;
uniform float uScrapScale;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vCol;
varying float vAlpha;
varying float vKind;
varying float vGlyph;

vec3 rotAxis(vec3 v, vec3 k, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return v * c + cross(k, v) * s + k * (dot(k, v) * (1.0 - c));
}

void main() {
  vUv = uv;
  float kind = aMisc.w;
  vKind = kind;
  vGlyph = aLook.x;
  float depth = aSeed.z;
  float isGlyph = step(1.5, kind);
  float s = (fract(aSeed.x + uTravel * aLook.z / uL) - 0.5) * uL;
  float edge = 1.0 - smoothstep(uL * 0.5 - 0.5, uL * 0.5, abs(s));
  float alpha = mix(uScrapAmt, uGlyphAmt, isGlyph) * edge * uOpacity;
  vCol = vec3(1.0);
  if (alpha < 0.002) {
    vAlpha = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float lane = aSeed.y;
  float a = lane * uR * mix(1.0, 0.55, uConverge);
  vec2 head = flowPos(s, a, lane, aSeed.w, aLook.w);
  vec2 t = head - flowPos(s - 0.03, a, lane, aSeed.w, aLook.w);
  t = t / max(length(t), 0.00001);
  vec2 n = vec2(-t.y, t.x);
  float ft = uTime * aMisc.y + aMisc.x;
  head += n * (sin(ft) * 0.06 * uFlutter) + vec2(0.0, cos(ft * 0.7 + 1.3) * 0.02 * uFlutter);
  float G = gustAt(head.x / uAspect);
  head += t * (G * 0.08);

  vec3 paper = vec3(position.x * 0.84 + position.y * 0.24, position.y * 0.32, 0.0);
  vec3 leaf = vec3(position.x * 0.7, position.y * 0.34, 0.0);
  vec3 glyph = vec3(position.x * 0.55, position.y * 0.62, 0.0);
  vec3 lp = kind < 0.5 ? paper : (kind < 1.5 ? leaf : glyph);
  float sc = aMisc.z * mix(uScrapScale, 1.0, isGlyph) * (1.0 + G * 0.3);
  lp = rotAxis(lp * sc, aSpin.xyz, uSpinT * aSpin.w + aMisc.x);
  float z = mix(-20.0, 3.0, depth);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(toWorld(head, z) + lp, 1.0);

  float ci = aLook.y;
  vec3 c = ci < 0.5 ? vec3(1.0) : (ci < 1.5 ? vec3(0.749, 0.914, 1.0) : vec3(0.498, 0.839, 0.878));
  vCol = mix(c, vec3(0.051, 0.133, 0.2), (1.0 - depth) * 0.7);
  vAlpha = alpha;
}
`;

export const FLAKE_FRAG = /* glsl */ `
uniform sampler2D uGlyphs;
varying vec2 vUv;
varying vec3 vCol;
varying float vAlpha;
varying float vKind;
varying float vGlyph;
void main() {
  float gi = floor(vGlyph + 0.5);
  float cx = mod(gi, 8.0);
  float cy = floor(gi / 8.0);
  vec2 guv = vec2((cx + vUv.x) / 8.0, 1.0 - (cy + 1.0 - vUv.y) / 4.0);
  float glyph = texture2D(uGlyphs, guv).r;
  float leaf = smoothstep(0.0, 0.08, sin(3.14159265 * vUv.x) * 0.5 - abs(vUv.y - 0.5));
  float m = vKind > 1.5 ? glyph : (vKind > 0.5 ? leaf : 1.0);
  gl_FragColor = vec4(vCol, vAlpha * m);
}
`;
