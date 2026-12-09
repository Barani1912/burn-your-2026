import * as THREE from 'three';
import type { PaperRect } from '../../shared/types';
import { createBurnAudioEngine } from './audio';
import { createSeededRng } from './edge';
import { drawAgedParchmentPaper } from './paperTexture';

export const REALISTIC_BURN_DURATION_MS = 6800;

export interface WebGLBurnFrameRenderer {
  /** Renders a deterministic frame for normalized progress t in [0, 1] and elapsed seconds */
  renderAt: (progress: number, elapsedSec: number, dtSec: number) => void;
  /** Resizes the renderer cleanly */
  resize: (width: number, height: number, dpr: number) => void;
  /** Disposes all GPU geometries, shaders, textures, and clears ephemeral paper canvas */
  dispose: () => void;
}

export interface WebGLBurnEngineOptions {
  canvas: HTMLCanvasElement;
  seed: number;
  letterText?: string;
  paperRect?: PaperRect | null;
  durationMs?: number;
  transparentBackdrop?: boolean;
  onFirstFrame?: () => void;
  onBluePhase?: () => void;
  onComplete: () => void;
  onFallback?: () => void;
}

export interface WebGLBurnEngineHandle {
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

const GLSL_NOISE_LIB = /* glsl */ `
  vec3 mod289_3(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289_2(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute_3(vec3 x) { return mod289_3(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(
      0.211324865405187,
      0.366025403784439,
      -0.577350269189626,
      0.024390243902439
    );
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289_2(i);
    vec3 p = permute_3(
      permute_3(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0)
    );
    vec3 m = max(
      0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)),
      0.0
    );
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  float fbm5(vec2 st) {
    float value = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
      value += amp * snoise(st);
      st *= 2.02;
      amp *= 0.5;
    }
    return value;
  }

  float fbm3(vec2 st) {
    float value = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      value += amp * snoise(st);
      st *= 2.05;
      amp *= 0.5;
    }
    return value;
  }

  float computeBurnField(vec2 uv, vec2 seedOffset) {
    float macro = fbm5(uv * vec2(3.1, 3.6) + seedOffset);
    float detail = fbm3(uv * vec2(9.5, 10.5) - seedOffset * 1.7);
    float edgeBias = (1.0 - abs(uv.x - 0.5) * 2.0) * 0.09;
    return uv.y * 0.80 + edgeBias + macro * 0.24 + detail * 0.08;
  }

  float burnThresholdForProgress(float p) {
    // Immediate ignition at bottom edge by p ~ 0.06 (~400ms), then steady slow burn
    // reaching 1.52 so 100% of the top edge burns completely away with zero stuck scraps
    float ignite = smoothstep(0.0, 0.06, p);
    float burnP = clamp((p - 0.06) / 0.82, 0.0, 1.0);
    float smoothP = burnP * burnP * (3.0 - 2.0 * burnP);
    float paced = mix(burnP, smoothP, 0.45);
    return mix(-0.72, -0.04, ignite) + mix(0.0, 1.56, paced);
  }
`;

const BACKDROP_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.999, 1.0);
  }
`;

const BACKDROP_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uProgress;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    float dist = length((vUv - vec2(0.5, 0.46)) * vec2(1.0, 1.25));

    float burnActivity = smoothstep(0.02, 0.24, uProgress) * (1.0 - smoothstep(0.74, 0.96, uProgress));
    float flicker = 0.92 + 0.08 * sin(uTime * 8.0) * cos(uTime * 5.3);

    vec3 hearthEdge = vec3(0.078, 0.047, 0.027);
    vec3 hearthMid = vec3(0.220, 0.105, 0.043);
    vec3 fireBloom = vec3(0.760, 0.340, 0.095) * burnActivity * flicker;

    float radialWarm = exp(-dist * 2.1);
    vec3 warmBg = mix(hearthEdge, hearthMid, radialWarm) + fireBloom * exp(-dist * 2.9) * 0.65;

    gl_FragColor = vec4(warmBg, 1.0);
  }
`;

const PAPER_VERTEX_SHADER = /* glsl */ `
  precision highp float;
  uniform float uProgress;
  uniform float uTime;
  uniform vec2 uSeedOffset;

  varying vec2 vUv;
  varying float vCurl;

  ${GLSL_NOISE_LIB}

  void main() {
    vUv = uv;
    float field = computeBurnField(uv, uSeedOffset);
    float threshold = burnThresholdForProgress(uProgress);
    float edgeDist = field - threshold;

    vec3 pos = position;
    float curlZone = smoothstep(0.24, 0.0, edgeDist) * step(-0.04, edgeDist);
    // Zero curl at exact t=0 so initial frame matches static DOM paper identically
    float activeMask = smoothstep(0.0, 0.035, uProgress);
    float curl = pow(curlZone, 1.65) * activeMask;

    float flutter = sin(uv.x * 11.0 + uTime * 5.2) * cos(uv.y * 7.5 - uTime * 3.8);
    pos.z += curl * 0.28 + curl * flutter * 0.028;
    pos.y += curl * 0.045;
    pos.x += (0.5 - uv.x) * curl * 0.035;

    vCurl = curl;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const PAPER_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D uPaperTex;
  uniform float uProgress;
  uniform float uTime;
  uniform vec2 uSeedOffset;
  uniform vec2 uPaperPxSize;
  uniform float uCornerRadiusPx;

  varying vec2 vUv;
  varying float vCurl;

  ${GLSL_NOISE_LIB}

  float sdRoundBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  void main() {
    // Match the DOM letter's exact rounded corners
    vec2 pxPos = (vUv - 0.5) * uPaperPxSize;
    float dBox = sdRoundBox(pxPos, uPaperPxSize * 0.5, uCornerRadiusPx);
    if (dBox > 0.0) {
      discard;
    }

    float field = computeBurnField(vUv, uSeedOffset);
    float fineNoise = fbm3(vUv * 26.0 + uSeedOffset * 2.3);
    float threshold = burnThresholdForProgress(uProgress);

    float edgeDist = field + fineNoise * 0.025 - threshold;

    if (edgeDist < 0.0) {
      discard;
    }

    vec4 tex = texture2D(uPaperTex, vUv);
    vec3 col = tex.rgb;

    // Gentle paper edge anti-aliasing
    float cornerAlpha = smoothstep(0.5, -0.8, dBox);

    col *= 1.0 - vCurl * 0.16;

    float activeRamp = smoothstep(0.0, 0.025, uProgress);
    float burnBand = 0.21 * activeRamp;
    if (burnBand > 0.001 && edgeDist < burnBand) {
      float n = edgeDist / burnBand;
      float flicker = 0.86 + 0.14 * sin(uTime * 11.0 + fineNoise * 12.0);
      float emberCracks = smoothstep(0.24, 0.55, fbm3(vUv * 42.0 - vec2(0.0, uTime * 0.45)));

      vec3 whiteHot = vec3(1.0, 0.95, 0.72) * 1.32 * flicker;
      vec3 brightFlame = vec3(1.0, 0.54, 0.10) * 1.15 * flicker;
      vec3 deepEmber = vec3(0.68, 0.12, 0.03);
      vec3 blackChar = vec3(0.075, 0.048, 0.035);
      vec3 scorchBrown = vec3(0.38, 0.20, 0.085);
      vec3 toastTan = vec3(0.76, 0.53, 0.30);

      if (n < 0.075) {
        float t = n / 0.075;
        col = mix(whiteHot, brightFlame, t);
      } else if (n < 0.19) {
        float t = (n - 0.075) / 0.115;
        col = mix(brightFlame, deepEmber, smoothstep(0.0, 0.65, t));
        col = mix(col, blackChar, smoothstep(0.45, 1.0, t));
      } else if (n < 0.44) {
        float t = (n - 0.19) / 0.25;
        vec3 crackedChar = mix(blackChar, deepEmber * 1.25, emberCracks * (1.0 - t) * 0.85);
        col = mix(crackedChar, scorchBrown, smoothstep(0.55, 1.0, t));
      } else {
        float t = (n - 0.44) / 0.56;
        vec3 heatTint = mix(scorchBrown, toastTan, smoothstep(0.0, 0.5, t));
        col = mix(heatTint, col, smoothstep(0.15, 1.0, t));
      }
    }

    gl_FragColor = vec4(col, cornerAlpha);
  }
`;

const FLAME_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform float uProgress;
  uniform float uTime;
  uniform vec2 uSeedOffset;
  varying vec2 vUv;

  ${GLSL_NOISE_LIB}

  void main() {
    // flameMesh is 1.6x wider and 2.1x taller, shifted +0.28*paperH upward so flames
    // have ample room to rise and taper above the paper top edge with zero flat cutoff
    vec2 paperUv = vec2(
      (vUv.x - 0.5) * 1.60 + 0.5,
      (vUv.y - 0.5) * 2.10 + 0.78
    );

    float burnActive = smoothstep(0.015, 0.08, uProgress) * (1.0 - smoothstep(0.78, 0.92, uProgress));
    if (burnActive <= 0.001) {
      discard;
    }

    float threshold = burnThresholdForProgress(uProgress);
    float field = computeBurnField(paperUv, uSeedOffset);

    float edgeDelta = field - threshold;
    // Flames rise above the active combustion front and taper softly into thin air
    float verticalMask = smoothstep(-0.14, 0.01, edgeDelta) * smoothstep(0.32, 0.0, edgeDelta);
    float topEnvelope = smoothstep(1.62, 0.92, paperUv.y) * smoothstep(-0.22, 0.04, paperUv.y);
    float xMask = smoothstep(-0.22, 0.08, paperUv.x) * smoothstep(1.22, 0.92, paperUv.x);

    vec2 flameCoord = vec2(paperUv.x * 7.8, paperUv.y * 4.8 - uTime * 2.8);
    float tongue = fbm5(flameCoord + uSeedOffset * 1.3);
    float fineTongue = fbm3(vec2(paperUv.x * 16.0, paperUv.y * 9.5 - uTime * 4.2));
    float combinedNoise = tongue * 0.68 + fineTongue * 0.32;
    float lick = smoothstep(-0.12, 0.52, combinedNoise + verticalMask * 0.55);

    float alpha = clamp(verticalMask * topEnvelope * xMask * lick * burnActive * 1.08, 0.0, 0.92);

    if (alpha <= 0.004) {
      discard;
    }

    vec3 deepCrimson = vec3(0.82, 0.14, 0.01);
    vec3 fireOrange = vec3(1.0, 0.44, 0.04);
    vec3 goldCore = vec3(1.0, 0.84, 0.34);

    vec3 flameColor = mix(deepCrimson, fireOrange, smoothstep(0.10, 0.55, lick));
    flameColor = mix(flameColor, goldCore, smoothstep(0.66, 0.96, lick));

    gl_FragColor = vec4(flameColor * alpha, alpha);
  }
`;

const SPARK_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (260.0 / max(0.5, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SPARK_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    float soft = pow(1.0 - r, 2.2);
    gl_FragColor = vec4(vColor, soft * vAlpha);
  }
`;

function wrapLetterLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = word;
        } else {
          let slice = '';
          for (const ch of Array.from(word)) {
            if (ctx.measureText(slice + ch).width <= maxWidth) {
              slice += ch;
            } else {
              if (slice) lines.push(slice);
              slice = ch;
            }
          }
          current = slice;
        }
      }
    }
    if (current) {
      lines.push(current);
    }
  }
  return lines;
}

export function createRealisticPaperCanvas(
  seed: number,
  letterText = '',
  cssWidth = 360,
  cssHeight = 460
): HTMLCanvasElement {
  const scale = 1.5;
  const canvas = document.createElement('canvas');
  drawAgedParchmentPaper(canvas, cssWidth, cssHeight, seed, scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const compact = cssHeight < 290;
  const padX = compact ? 20 : 26;
  const padTop = compact ? 18 : 26;
  const lineH = 30;

  // Match CSS textarea text starting cleanly from line 1
  const trimmed = letterText.trim();
  if (trimmed.length > 0) {
    ctx.fillStyle = '#1f130a';
    ctx.font = '17px "Newsreader", Georgia, serif';
    ctx.textBaseline = 'middle';
    const lines = wrapLetterLines(ctx, letterText, cssWidth - padX * 2);
    const startY = padTop + lineH * 0.5;
    const maxLines = Math.max(1, Math.floor((cssHeight - startY) / lineH) + 1);
    for (let i = 0; i < Math.min(lines.length, maxLines); i += 1) {
      ctx.fillText(lines[i], padX, startY + i * lineH);
    }
  }

  ctx.restore();
  return canvas;
}

interface BurnParticle {
  active: boolean;
  kind: 'spark' | 'ash' | 'smoke';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  baseSize: number;
  color: [number, number, number];
}

function computeAlignedPaperGeometry(
  viewW: number,
  viewH: number,
  fovDeg: number,
  camZ: number,
  paperRect?: PaperRect | null
): {
  paperW: number;
  paperH: number;
  centerX: number;
  centerY: number;
  pxW: number;
  pxH: number;
} {
  const worldH = 2 * camZ * Math.tan((fovDeg * Math.PI) / 360);
  const worldW = worldH * (viewW / Math.max(1, viewH));

  if (paperRect && paperRect.width > 0 && paperRect.height > 0) {
    const pxToWorld = worldH / Math.max(1, viewH);
    return {
      paperW: paperRect.width * pxToWorld,
      paperH: paperRect.height * pxToWorld,
      centerX: ((paperRect.left + paperRect.width * 0.5) / viewW - 0.5) * worldW,
      centerY: (0.5 - (paperRect.top + paperRect.height * 0.5) / viewH) * worldH,
      pxW: paperRect.width,
      pxH: paperRect.height,
    };
  }

  return {
    paperW: 1.95,
    paperH: 2.5,
    centerX: 0,
    centerY: 0.08,
    pxW: 360,
    pxH: 460,
  };
}

export function createWebGLBurnFrameRenderer(options: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  dpr?: number;
  seed: number;
  letterText?: string;
  paperRect?: PaperRect | null;
  preserveDrawingBuffer?: boolean;
  transparentBackdrop?: boolean;
}): WebGLBurnFrameRenderer | null {
  const {
    canvas,
    width,
    height,
    dpr = 1,
    seed,
    letterText = '',
    paperRect = null,
    preserveDrawingBuffer = false,
    transparentBackdrop = false,
  } = options;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: transparentBackdrop,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer,
    });
  } catch {
    return null;
  }

  if (transparentBackdrop) {
    renderer.setClearColor(0x000000, 0);
  }
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);

  const FOV = 36;
  const CAM_Z = 5.5;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, width / Math.max(1, height), 0.1, 20);
  camera.position.set(0, 0, CAM_Z);

  const aligned = computeAlignedPaperGeometry(width, height, FOV, CAM_Z, paperRect);

  const rng = createSeededRng((seed ^ 0xa5a5a5a5) >>> 0);
  const seedOffset = new THREE.Vector2(
    (rng() - 0.5) * 40.0,
    (rng() - 0.5) * 40.0
  );

  const paperCanvas = createRealisticPaperCanvas(
    seed,
    letterText,
    aligned.pxW,
    aligned.pxH
  );
  const paperTex = new THREE.CanvasTexture(paperCanvas);
  // Keep raw sRGB pass-through in ShaderMaterial so pixel colors match 2D canvas 1:1
  paperTex.colorSpace = THREE.NoColorSpace;
  paperTex.minFilter = THREE.LinearFilter;
  paperTex.magFilter = THREE.LinearFilter;

  // 1. Backdrop quad (used in 9:16 export; live stage uses seamless full-screen CSS backdrop)
  const backdropGeo = new THREE.PlaneGeometry(2, 2);
  const backdropMat = new THREE.ShaderMaterial({
    vertexShader: BACKDROP_VERTEX_SHADER,
    fragmentShader: BACKDROP_FRAGMENT_SHADER,
    uniforms: {
      uProgress: { value: 0 },
      uTime: { value: 0 },
    },
    depthWrite: false,
    depthTest: false,
  });
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
  backdropMesh.frustumCulled = false;
  backdropMesh.renderOrder = -10;
  if (!transparentBackdrop) {
    scene.add(backdropMesh);
  }

  // 2. 3D Curling Paper Mesh aligned 1:1 with the DOM paper sheet
  const paperGeo = new THREE.PlaneGeometry(aligned.paperW, aligned.paperH, 84, 96);
  const paperMat = new THREE.ShaderMaterial({
    vertexShader: PAPER_VERTEX_SHADER,
    fragmentShader: PAPER_FRAGMENT_SHADER,
    uniforms: {
      uPaperTex: { value: paperTex },
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uSeedOffset: { value: seedOffset },
      uPaperPxSize: { value: new THREE.Vector2(aligned.pxW, aligned.pxH) },
      uCornerRadiusPx: { value: 6.0 },
    },
    side: THREE.DoubleSide,
    transparent: true,
  });
  const paperMesh = new THREE.Mesh(paperGeo, paperMat);
  paperMesh.position.set(aligned.centerX, aligned.centerY, 0);
  paperMesh.renderOrder = 1;
  scene.add(paperMesh);

  // 3. Procedural Flame Tongues Layer extending well above the paper top edge
  const flameGeo = new THREE.PlaneGeometry(
    aligned.paperW * 1.6,
    aligned.paperH * 2.1,
    1,
    1
  );
  const flameMat = new THREE.ShaderMaterial({
    vertexShader: FLAME_VERTEX_SHADER,
    fragmentShader: FLAME_FRAGMENT_SHADER,
    uniforms: {
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uSeedOffset: { value: seedOffset },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flameMesh = new THREE.Mesh(flameGeo, flameMat);
  flameMesh.position.set(
    aligned.centerX,
    aligned.centerY + aligned.paperH * 0.28,
    0.08
  );
  flameMesh.renderOrder = 2;
  scene.add(flameMesh);

  // 4. Pooled Sparks + Ash + Smoke Particles
  const SPARK_COUNT = 180;
  const ASH_COUNT = 95;
  const TOTAL_POINTS = SPARK_COUNT + ASH_COUNT;
  const particles: BurnParticle[] = Array.from({ length: TOTAL_POINTS }, (_, idx) => ({
    active: false,
    kind: idx < SPARK_COUNT ? 'spark' : idx < SPARK_COUNT + 60 ? 'ash' : 'smoke',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 1,
    baseSize: 0.05,
    color: [1, 0.6, 0.2],
  }));

  const positions = new Float32Array(TOTAL_POINTS * 3);
  const sizes = new Float32Array(TOTAL_POINTS);
  const alphas = new Float32Array(TOTAL_POINTS);
  const colors = new Float32Array(TOTAL_POINTS * 3);

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  sparkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  sparkGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const sparkMat = new THREE.ShaderMaterial({
    vertexShader: SPARK_VERTEX_SHADER,
    fragmentShader: SPARK_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.renderOrder = 4;
  scene.add(sparkPoints);

  const ashGeo = new THREE.BufferGeometry();
  const ashPositions = new Float32Array(ASH_COUNT * 3);
  const ashSizes = new Float32Array(ASH_COUNT);
  const ashAlphas = new Float32Array(ASH_COUNT);
  const ashColors = new Float32Array(ASH_COUNT * 3);
  ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPositions, 3));
  ashGeo.setAttribute('aSize', new THREE.BufferAttribute(ashSizes, 1));
  ashGeo.setAttribute('aAlpha', new THREE.BufferAttribute(ashAlphas, 1));
  ashGeo.setAttribute('aColor', new THREE.BufferAttribute(ashColors, 3));

  const ashMat = new THREE.ShaderMaterial({
    vertexShader: SPARK_VERTEX_SHADER,
    fragmentShader: SPARK_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const ashPoints = new THREE.Points(ashGeo, ashMat);
  ashPoints.renderOrder = 3;
  scene.add(ashPoints);

  const spawnParticle = (p: BurnParticle, burnFrontY: number): void => {
    p.active = true;
    p.age = 0;
    p.x = aligned.centerX + (rng() - 0.5) * aligned.paperW * 0.94;
    p.y = burnFrontY + (rng() - 0.5) * 0.24;
    p.z = 0.08 + rng() * 0.16;

    if (p.kind === 'spark') {
      p.life = 0.7 + rng() * 1.1;
      p.vx = (rng() - 0.5) * 0.36;
      p.vy = 0.65 + rng() * 0.95;
      p.vz = (rng() - 0.5) * 0.18;
      p.baseSize = 0.06 + rng() * 0.085;
      const tone = rng();
      if (tone > 0.68) {
        p.color = [1.0, 0.9, 0.48];
      } else if (tone > 0.25) {
        p.color = [1.0, 0.48, 0.12];
      } else {
        p.color = [0.92, 0.22, 0.05];
      }
    } else if (p.kind === 'ash') {
      p.life = 1.1 + rng() * 1.4;
      p.vx = (rng() - 0.5) * 0.3;
      p.vy = 0.32 + rng() * 0.45;
      p.vz = (rng() - 0.5) * 0.15;
      p.baseSize = 0.085 + rng() * 0.1;
      p.color = [0.14, 0.10, 0.08];
    } else {
      p.life = 1.3 + rng() * 1.2;
      p.vx = (rng() - 0.5) * 0.2;
      p.vy = 0.4 + rng() * 0.42;
      p.vz = -0.05 + rng() * 0.1;
      p.baseSize = 0.36 + rng() * 0.38;
      p.color = [0.46, 0.36, 0.30];
    }
  };

  let disposed = false;

  const renderAt = (progress: number, elapsedSec: number, dtSec: number) => {
    if (disposed) {
      return;
    }

    const p = Math.max(0, Math.min(1, progress));
    backdropMat.uniforms.uProgress.value = p;
    backdropMat.uniforms.uTime.value = elapsedSec;
    paperMat.uniforms.uProgress.value = p;
    paperMat.uniforms.uTime.value = elapsedSec;
    flameMat.uniforms.uProgress.value = p;
    flameMat.uniforms.uTime.value = elapsedSec;

    const burnP = Math.min(1, p / 0.85);
    const smoothP = burnP * burnP * (3 - 2 * burnP);
    const paced = burnP * 0.45 + smoothP * 0.55;
    const burnFrontY =
      aligned.centerY - aligned.paperH * 0.5 + paced * (aligned.paperH * 1.05);

    if (p > 0.015 && p < 0.84) {
      const targetSpawn = Math.max(1, Math.round(dtSec * 120));
      let spawned = 0;
      for (let i = 0; i < TOTAL_POINTS && spawned < targetSpawn; i += 1) {
        if (!particles[i].active) {
          spawnParticle(particles[i], burnFrontY);
          spawned += 1;
        }
      }
    }

    for (let i = 0; i < SPARK_COUNT; i += 1) {
      const pt = particles[i];
      if (pt.active) {
        pt.age += dtSec;
        if (pt.age >= pt.life) {
          pt.active = false;
        } else {
          const swirl = Math.sin(elapsedSec * 3.6 + i * 0.7) * 0.4;
          pt.vx += swirl * dtSec * 0.7;
          pt.x += pt.vx * dtSec;
          pt.y += pt.vy * dtSec;
          pt.z += pt.vz * dtSec;
          pt.vy *= 1 - dtSec * 0.3;
        }
      }

      const idx3 = i * 3;
      if (pt.active) {
        const lifeNorm = 1 - pt.age / pt.life;
        positions[idx3] = pt.x;
        positions[idx3 + 1] = pt.y;
        positions[idx3 + 2] = pt.z;
        sizes[i] = pt.baseSize * (0.4 + 0.6 * lifeNorm);
        alphas[i] = Math.min(1, lifeNorm * 1.15);
        colors[idx3] = pt.color[0];
        colors[idx3 + 1] = pt.color[1];
        colors[idx3 + 2] = pt.color[2];
      } else {
        alphas[i] = 0;
        sizes[i] = 0;
      }
    }

    for (let j = 0; j < ASH_COUNT; j += 1) {
      const pt = particles[SPARK_COUNT + j];
      if (pt.active) {
        pt.age += dtSec;
        if (pt.age >= pt.life) {
          pt.active = false;
        } else {
          const drift = Math.cos(elapsedSec * 2.1 + j * 1.1) * 0.22;
          pt.x += (pt.vx + drift) * dtSec;
          pt.y += pt.vy * dtSec;
          pt.z += pt.vz * dtSec;
        }
      }

      const idx3 = j * 3;
      if (pt.active) {
        const ageNorm = pt.age / pt.life;
        const lifeNorm = 1 - ageNorm;
        ashPositions[idx3] = pt.x;
        ashPositions[idx3 + 1] = pt.y;
        ashPositions[idx3 + 2] = pt.z;
        if (pt.kind === 'smoke') {
          ashSizes[j] = pt.baseSize * (0.65 + ageNorm * 1.4);
          ashAlphas[j] = Math.sin(ageNorm * Math.PI) * 0.14;
        } else {
          ashSizes[j] = pt.baseSize * (0.7 + 0.3 * lifeNorm);
          ashAlphas[j] = lifeNorm * 0.65;
        }
        ashColors[idx3] = pt.color[0];
        ashColors[idx3 + 1] = pt.color[1];
        ashColors[idx3 + 2] = pt.color[2];
      } else {
        ashAlphas[j] = 0;
        ashSizes[j] = 0;
      }
    }

    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.aSize.needsUpdate = true;
    sparkGeo.attributes.aAlpha.needsUpdate = true;
    sparkGeo.attributes.aColor.needsUpdate = true;

    ashGeo.attributes.position.needsUpdate = true;
    ashGeo.attributes.aSize.needsUpdate = true;
    ashGeo.attributes.aAlpha.needsUpdate = true;
    ashGeo.attributes.aColor.needsUpdate = true;

    renderer.render(scene, camera);
  };

  const resize = (nextW: number, nextH: number, nextDpr: number) => {
    if (disposed || nextW <= 0 || nextH <= 0) {
      return;
    }
    renderer.setPixelRatio(nextDpr);
    renderer.setSize(nextW, nextH, false);
    camera.aspect = nextW / nextH;
    camera.updateProjectionMatrix();
  };

  resize(width, height, dpr);

  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    const pCtx = paperCanvas.getContext('2d');
    if (pCtx) {
      pCtx.clearRect(0, 0, paperCanvas.width, paperCanvas.height);
    }
    paperTex.dispose();
    backdropGeo.dispose();
    backdropMat.dispose();
    paperGeo.dispose();
    paperMat.dispose();
    flameGeo.dispose();
    flameMat.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    ashGeo.dispose();
    ashMat.dispose();
    renderer.dispose();
  };

  return {
    renderAt,
    resize,
    dispose,
  };
}

export function createWebGLBurnEngine(
  options: WebGLBurnEngineOptions
): WebGLBurnEngineHandle {
  const {
    canvas,
    seed,
    letterText = '',
    paperRect = null,
    durationMs = REALISTIC_BURN_DURATION_MS,
    transparentBackdrop = false,
    onFirstFrame,
    onBluePhase,
    onComplete,
    onFallback,
  } = options;

  const initW = canvas.clientWidth > 0 ? canvas.clientWidth : window.innerWidth || 440;
  const initH = canvas.clientHeight > 0 ? canvas.clientHeight : window.innerHeight || 560;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const frameRenderer = createWebGLBurnFrameRenderer({
    canvas,
    width: initW,
    height: initH,
    dpr,
    seed,
    letterText,
    paperRect,
    transparentBackdrop,
  });

  if (!frameRenderer) {
    onFallback?.();
    return { setPaused: () => {}, dispose: () => {} };
  }

  let disposed = false;
  let completed = false;
  let paused = false;
  let blueNotified = false;
  let rafId = 0;
  let elapsedAccumMs = 0;
  let lastTime: number | null = null;
  let resizeObserver: ResizeObserver | null = null;
  const audio = createBurnAudioEngine({ seed, lowMotion: false });

  // Draw frame 0 synchronously before revealing so there is zero blank-square gap
  frameRenderer.renderAt(0, 0, 0);
  onFirstFrame?.();

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      const w = canvas.clientWidth > 0 ? canvas.clientWidth : window.innerWidth || 440;
      const h = canvas.clientHeight > 0 ? canvas.clientHeight : window.innerHeight || 560;
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      frameRenderer.resize(w, h, nextDpr);
    });
    resizeObserver.observe(canvas);
  }

  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    if (rafId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    audio.dispose();
    frameRenderer.dispose();
  };

  const tick = (now: number) => {
    if (disposed || completed || paused) {
      return;
    }
    if (lastTime === null) {
      lastTime = now;
    }
    const rawDeltaMs = Math.max(0, now - lastTime);
    const dtSec = Math.min(rawDeltaMs / 1000, 0.05);
    lastTime = now;
    elapsedAccumMs += Math.min(rawDeltaMs, 50);
    const progress = Math.min(1, elapsedAccumMs / durationMs);

    if (!blueNotified && progress >= 0.74) {
      blueNotified = true;
      onBluePhase?.();
    }

    audio.setProgress(progress);
    frameRenderer.renderAt(progress, elapsedAccumMs / 1000, dtSec);

    if (progress >= 1) {
      completed = true;
      dispose();
      onComplete();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const setPaused = (nextPaused: boolean) => {
    if (disposed || completed || paused === nextPaused) {
      return;
    }
    paused = nextPaused;
    audio.setPaused(paused);
    if (paused) {
      if (rafId !== 0 && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = null;
    } else {
      lastTime = null;
      rafId = requestAnimationFrame(tick);
    }
  };

  rafId = requestAnimationFrame(tick);

  return { setPaused, dispose };
}
