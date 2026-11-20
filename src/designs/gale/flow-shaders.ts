// GLSL for the Gale · Flow scene: swirl ribbons instead of straight streaks. The sky, its
// upscale blit and the paper scraps / letter flakes are reused from scene-shaders.ts; the flow
// field below is a verbatim copy of the private FLOW chunk there, so the ribbons follow exactly
// the same per-page currents (and share the same uniforms) as the scraps.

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

/** Swirl ribbons: one shared strip (x = 0 tail .. 1 head, y = -0.5..0.5 across) per instance.
 *  The vertex shader builds the stroke's path: a body that rides the flow field with a
 *  travelling perpendicular wave, optionally a curl at the start, and a spiral curl at the end.
 *  Strip vertices are split between the regions [0, vs] start curl, [vs, ve] body, [ve, 1] end
 *  curl; the split slides smoothly as a page's curl amount changes. */
export const RIBBON_VERT = /* glsl */ `
${FLOW}
attribute vec4 aSeed;   // phase, depth (0 far..1 near), current (-1 / +1), hash
attribute vec4 aShape;  // speed, body length, width, brightness
attribute vec4 aCurl;   // end turns, start turns, curl radius, curl threshold
attribute vec4 aMisc;   // tint, isBar, density rank, kind (0 normal, 1 hero, 2 gust)
uniform float uTravel;
uniform float uLen;
uniform float uWidth;
uniform float uAlpha;
uniform float uDensity;
uniform float uBars;
uniform float uBarTime;
uniform float uLayers;
uniform float uTintK;
uniform float uPx;        // one device pixel in normalised units
uniform float uCurl;      // 0..1 share of strokes that curl
uniform float uCurlR;     // curl radius multiplier (page x tempo x beat)
uniform float uTurnK;     // curl turn multiplier
uniform float uWaveAmp;
uniform float uWaveFreq;
uniform float uBraid;
uniform float uLife;
uniform float uSweep;     // gust-stroke strength / front (ndc x) / per-gust seed
uniform float uSweepPos;
uniform float uSweepSeed;
varying float vAlpha;
varying float vTint;
varying float vAcross;
varying float vFeather;
varying float vAlong;

float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }

// per-instance path state, written once at the top of main() and read by the helpers
float gA;
float gLane;
float gSgn;
float gHs;
float gS0;
float gLb;
float gGustM;
vec2 gStart;
vec2 gDir;
float gAmp;
float gK;
float gPhi;
float gPhi2;
float gBraidK;

vec2 spineAt(float fb) {
  if (gGustM > 0.5) return gStart + gDir * (fb * gLb);
  return flowPos(gS0 + fb * gLb, gA, gLane, gSgn, gHs);
}

// body point at fb (0..1) = flow spine + travelling perpendicular wave; dir = d(pos)/d(fb)
vec2 bodyAt(float fb, out vec2 dir) {
  vec2 p = spineAt(fb);
  vec2 t = p - spineAt(fb - 0.03);
  float tl = length(t);
  t = tl > 0.000001 ? t / tl : vec2(1.0, 0.0);
  vec2 n = vec2(-t.y, t.x);
  float sAbs = gS0 + fb * gLb;
  float arg = mix(6.2831853 * gK * fb + gPhi, 6.2831853 * 1.1 * sAbs + gPhi2, gBraidK);
  float dArg = mix(6.2831853 * gK, 6.2831853 * 1.1 * gLb, gBraidK);
  float env = 0.3 + 0.7 * sin(3.14159265 * fb);
  float dEnv = 0.7 * 3.14159265 * cos(3.14159265 * fb);
  float w = gAmp * env * sin(arg);
  float dw = gAmp * (dEnv * sin(arg) + env * cos(arg) * dArg);
  dir = t * gLb + n * dw;
  return p + n * w;
}

// spiral curl leaving p0 along d (unit), turning to side sg, radius shrinking toward the centre
vec2 curlAt(vec2 p0, vec2 d, float sg, float u, float r0, float turns, out vec2 dir) {
  vec2 nn = vec2(-d.y, d.x) * sg;
  float k = turns * 6.2831853;
  float ph = u * k;
  float r = r0 * (1.0 - 0.58 * u);
  vec2 rad = -nn * cos(ph) + d * sin(ph);
  vec2 drad = nn * sin(ph) + d * cos(ph);
  dir = rad * (-0.58 * r0) + drad * (r * k);
  return p0 + nn * r0 + rad * r;
}

vec2 safeDir(vec2 d) {
  float l = length(d);
  return l > 0.000001 ? d / l : vec2(1.0, 0.0);
}

void main() {
  float v = position.x;
  vAcross = uv.y;
  vAlong = v;
  float depth = aSeed.y;
  float dl = mix(depth, (floor(depth * 2.999) + 0.5) / 3.0, max(uLayers, 0.5));
  float sizeK = mix(0.55, 1.3, dl);
  float hs = aSeed.w;
  float kind = aMisc.w;
  float isGust = step(1.5, kind);
  float isHero = step(0.5, kind) * (1.0 - isGust);
  gGustM = isGust;
  gSgn = aSeed.z;
  gHs = hs;

  // ---- life cycle: each cycle the stroke respawns somewhere new, draws in, swoops, curls, erases
  float life = (1.3 + 1.6 * aShape.y) * uLife;
  float cyc;
  float lam;
  if (isGust > 0.5) {
    cyc = uSweepSeed;
    lam = 0.5;
  } else {
    float c = aSeed.x + uTravel * aShape.x / life;
    cyc = floor(c);
    lam = fract(c);
  }
  float r1 = h11(cyc * 1.37 + hs * 91.7);
  float r2 = h11(cyc * 2.11 + hs * 53.3 + 0.5);
  float r3 = h11(cyc * 3.71 + hs * 17.9 + 0.25);
  float r4 = h11(cyc * 5.13 + hs * 29.1 + 0.75);

  gLane = r1 * 2.0 - 1.0;
  float isBar = aMisc.y * uBars;
  float a = gLane * uR * mix(1.0, 0.55, uConverge);
  float col = floor(a / 0.3);
  float cen = (col + 0.5) * 0.3;
  gA = mix(a, cen + (a - cen) * 0.15, isBar);

  gLb = aShape.y * sizeK * mix(1.0, uLen, 0.55);
  float drift = life * 0.9;
  float sMid = (r2 - 0.5) * uL * 0.8 + (lam - 0.5) * drift;

  float G;
  float alpha;
  float wHead;
  float wTail;
  if (isGust > 0.5) {
    // gust strokes: long, bright swoops drawn by the gust front as it sweeps left -> right
    float x0 = -1.35 + r3 * 1.9;
    float th = 0.06 + (r2 - 0.5) * 0.35;
    gDir = vec2(cos(th), sin(th));
    gStart = vec2(x0 * uAspect, (r1 * 2.0 - 1.0) * 0.85);
    gS0 = 0.0;
    G = uSweep;
    alpha = aShape.w * uSweep * 1.2;
    wHead = (uSweepPos - x0) * uAspect / gLb * 0.58;
    wTail = wHead - 0.9;
  } else {
    gS0 = sMid - 0.5 * gLb;
    G = gustAt(flowPos(sMid, gA, gLane, gSgn, gHs).x / uAspect);
    gLb *= 1.0 + G * 0.5;
    gS0 = sMid - 0.5 * gLb;

    // stats: bar lanes glow up to a stepped height that re-steps every few seconds
    float kb = floor(uBarTime);
    float hA = -0.65 + floor(h11(col * 7.31 + kb) * 5.0) * 0.36;
    float hB = -0.65 + floor(h11(col * 7.31 + kb + 1.0) * 5.0) * 0.36;
    float hBar = mix(hA, hB, smoothstep(0.8, 1.0, fract(uBarTime)));
    float barA = (1.0 - smoothstep(hBar - 0.06, hBar + 0.06, sMid)) * 2.4;
    float barF = mix(1.0 - uBars * 0.35, barA, isBar);

    float edge = 1.0 - smoothstep(uL * 0.5 - 0.45, uL * 0.5, abs(sMid));
    float vis = 1.0 - smoothstep(uDensity - 0.06, uDensity, aMisc.z);
    float fadeOut = 1.0 - 0.45 * smoothstep(0.55, 1.0, lam);
    alpha = aShape.w * mix(0.3, 1.0, dl) * uAlpha * edge * vis * barF * fadeOut
      * (1.0 + G * 1.5 + uPulse * uBeatK * 0.8);

    // drawn on from the tail, erased from behind (window over the strip, with tapered ends)
    float hd = clamp(lam / 0.55, 0.0, 1.0);
    float tl = clamp((lam - 0.38) / 0.62, 0.0, 1.0);
    wHead = mix(-0.1, 1.12, 1.0 - (1.0 - hd) * (1.0 - hd));
    wTail = mix(-0.12, 1.1, tl * tl);
  }

  if (alpha < 0.002) {
    // hidden stroke: collapse it outside the clip volume so it costs no fill
    vAlpha = 0.0;
    vTint = 0.0;
    vFeather = 1.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  // ---- shape
  gAmp = gLb * (0.05 + 0.07 * r3) * uWaveAmp * (1.0 + uPulse * uBeatK * 0.6 + G * 0.4) * (1.0 + isGust * 0.3);
  gK = (0.7 + 0.9 * r4) * uWaveFreq;
  gPhi = r3 * 6.2831853 - lam * 6.2831853 * 1.2; // crests travel along the stroke
  gPhi2 = (gSgn > 0.0 ? 0.0 : 3.14159265) - uTravel * 1.6;
  gBraidK = uBraid * (1.0 - isGust);

  float cf = smoothstep(aCurl.w, aCurl.w + 0.15, uCurl);
  float turnsE = min(aCurl.x * uTurnK, 1.75);
  float turnsS = min(aCurl.y * uTurnK, 1.4);
  float eF = turnsE > 0.0 ? cf : 0.0;
  float sF = turnsS > 0.0 ? cf * (1.0 - isGust) : 0.0;
  float ve = mix(1.0, 0.58, eF);
  float vs = 0.2 * sF;
  float r0 = aCurl.z * sizeK * uCurlR;
  float sgE = r1 > 0.5 ? 1.0 : -1.0;
  float sgS = r2 > 0.5 ? 1.0 : -1.0;

  vec2 pos;
  vec2 dir;
  if (v > ve) {
    vec2 d0;
    vec2 p0 = bodyAt(1.0, d0);
    float u = (v - ve) / max(1.0 - ve, 0.001);
    pos = curlAt(p0, safeDir(d0), sgE, u, r0 * eF, turnsE, dir);
  } else if (v < vs) {
    vec2 d0;
    vec2 p0 = bodyAt(0.0, d0);
    float u = (vs - v) / max(vs, 0.001);
    pos = curlAt(p0, -safeDir(d0), sgS, u, r0 * 0.8 * sF, turnsS, dir);
    dir = -dir;
  } else {
    float fb = (v - vs) / max(ve - vs, 0.001);
    pos = bodyAt(fb, dir);
  }
  vec2 t = safeDir(dir);
  vec2 n = vec2(-t.y, t.x);

  // ---- width: pointed ends, thicker belly, window-tapered while drawing / erasing
  float taper = pow(max(sin(3.14159265 * v), 0.0), 0.6);
  float bd = (v - 0.5 * (vs + ve)) / 0.22;
  float belly = 1.0 + 0.35 * exp(-bd * bd);
  float win = smoothstep(wTail, wTail + 0.1, v) * (1.0 - smoothstep(wHead - 0.1, wHead, v));
  float w = aShape.z * sizeK * mix(1.0, uWidth, 0.5) * (1.0 + G * 0.5 + uPulse * uBeatK * 0.25);
  float wv = w * taper * belly * win;
  float wDraw = wv > 0.0 ? max(wv, uPx * 1.5) : 0.0; // never thinner than ~1.5px: fade instead
  pos += n * (position.y * wDraw);

  float z = mix(-30.0, 3.0, dl);
  vAlpha = wDraw > 0.0 ? alpha * (wv / wDraw) : 0.0;
  vFeather = clamp(1.6 * uPx / max(wDraw, uPx), 0.05, 1.0);
  vTint = clamp(aMisc.x * uTintK + G * 0.8 + isHero * 0.4, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(toWorld(pos, z), 1.0);
}
`;

export const RIBBON_FRAG = /* glsl */ `
varying float vAlpha;
varying float vTint;
varying float vAcross;
varying float vFeather;
varying float vAlong;
void main() {
  float e = 1.0 - abs(vAcross * 2.0 - 1.0);      // 0 at the edges, 1 on the centre line
  float a = smoothstep(0.0, vFeather, e) * (0.7 + 0.3 * e); // feathered edge stands in for MSAA
  vec3 col = mix(vec3(0.50, 0.84, 0.88), vec3(0.75, 0.91, 1.0), smoothstep(0.1, 0.9, vAlong));
  col = mix(col, vec3(0.95, 0.99, 1.0), vTint * (0.35 + 0.65 * vAlong));
  gl_FragColor = vec4(col, vAlpha * a);
}
`;
