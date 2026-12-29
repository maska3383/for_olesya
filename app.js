(() => {
  'use strict';

  /* =========================================================================
     1. TELEGRAM MINI APP INTEGRATION
     ========================================================================= */
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  function initTelegram() {
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor('#000000');
      if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor('#000000');
      if (typeof tg.setBottomBarColor === 'function') tg.setBottomBarColor('#000000');
      if (typeof tg.disableVerticalSwipes === 'function') tg.disableVerticalSwipes();

      const applySafeAreas = () => {
        const root = document.documentElement;
        if (tg.safeAreaInset && typeof tg.safeAreaInset.top === 'number') {
          root.style.setProperty('--tg-safe-area-inset-top', `${tg.safeAreaInset.top}px`);
        }
        if (tg.contentSafeAreaInset && typeof tg.contentSafeAreaInset.top === 'number') {
          root.style.setProperty('--tg-content-safe-area-inset-top', `${tg.contentSafeAreaInset.top}px`);
        }
      };

      applySafeAreas();
      tg.onEvent('viewportChanged', () => {
        applySafeAreas();
        scheduleResize();
      });
      if (typeof tg.onEvent === 'function') {
        tg.onEvent('safeAreaChanged', () => {
          applySafeAreas();
          scheduleResize();
        });
        tg.onEvent('contentSafeAreaChanged', () => {
          applySafeAreas();
          scheduleResize();
        });
      }
    } catch (_) {
      // Безопасный запуск вне клиента Telegram (в обычном браузере)
    }
  }

  function triggerHaptic(type = 'soft') {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (type === 'success') {
        tg.HapticFeedback.notificationOccurred('success');
      } else {
        tg.HapticFeedback.impactOccurred(type);
      }
    } catch (_) {}
  }

  /* =========================================================================
     2. DOM & TYPEWRITER («для тебя:»)
     ========================================================================= */
  const canvas = document.getElementById('flower-canvas');
  const topCaptionEl = document.querySelector('.top-caption');
  const typedTextEl = document.getElementById('typed-text');
  const typedCursorEl = document.getElementById('typed-cursor');
  const messageEl = document.getElementById('flower-message');

  function startTopCaptionAnimation() {
    const targetText = 'для тебя:';
    topCaptionEl.classList.add('is-visible');
    let idx = 0;

    setTimeout(() => {
      const timer = setInterval(() => {
        idx += 1;
        typedTextEl.textContent = targetText.slice(0, idx);
        if (idx >= targetText.length) {
          clearInterval(timer);
          setTimeout(() => {
            typedCursorEl.classList.add('is-hidden');
          }, 2200);
        }
      }, 105);
    }, 260);
  }

  /* =========================================================================
     3. АДАПТИВНАЯ КОМПОЗИЦИЯ И РАЗМЕРЫ
     ========================================================================= */
  const state = {
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    isMobile: /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768,
    cx: window.innerWidth * 0.5,
    cy: window.innerHeight * 0.54,
    flowerSize: 340,
    gridCols: 58,
    pointerX: 0,
    pointerY: 0,
    targetPointerX: 0,
    targetPointerY: 0,
    messageShown: false,
    startTime: performance.now(),
  };

  function computeLayout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isLandscapeShort = w > h && h < 520;
    const topCaptionRect = topCaptionEl.getBoundingClientRect();
    const topReserve = Math.max(
      topCaptionRect.bottom + (isLandscapeShort ? 12 : 26),
      isLandscapeShort ? 48 : h * 0.19
    );
    const bottomReserve = isLandscapeShort ? 14 : 26;
    const availH = Math.max(180, h - topReserve - bottomReserve);

    // Цветок занимает ~84% квадратного FBO, поэтому 1.04*min гарантирует отсутствие обрезания лепестков
    const squareSize = Math.min(w * 1.04, availH * 1.02, 740);
    const cx = w * 0.5;
    const cy = topReserve + availH * 0.49;

    state.width = w;
    state.height = h;
    state.dpr = Math.min(window.devicePixelRatio || 1, state.isMobile ? 2 : 2);
    state.cx = cx;
    state.cy = cy;
    state.flowerSize = squareSize;
    state.gridCols = w < 380 ? 48 : w < 520 ? 54 : w < 840 ? 60 : 66;

    const root = document.documentElement;
    root.style.setProperty('--flower-cx', `${cx}px`);
    root.style.setProperty('--flower-cy', `${cy}px`);
    root.style.setProperty('--flower-size', `${squareSize}px`);
  }

  let resizeTimer = null;
  function scheduleResize() {
    if (resizeTimer) cancelAnimationFrame(resizeTimer);
    resizeTimer = requestAnimationFrame(() => {
      computeLayout();
      if (engine && engine.resize) engine.resize();
    });
  }

  window.addEventListener('resize', scheduleResize, { passive: true });
  window.addEventListener('orientationchange', () => {
    setTimeout(scheduleResize, 120);
    setTimeout(scheduleResize, 360);
  });

  /* =========================================================================
     4. ГЕНЕРАЦИЯ АТЛАСА СВЕТЯЩИХСЯ КИРИЛЛИЧЕСКИХ СИМВОЛОВ (1024x512 POT)
     ========================================================================= */
  // Ровно 32 символа (сетка 8x4), читающихся строками как в оригинальном видео
  const ATLAS_PHRASE = 'для тебя я люблю олеся для тебя ';

  function createGlyphAtlasCanvas() {
    const atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = 1024;
    atlasCanvas.height = 512;
    const ctx = atlasCanvas.getContext('2d');
    ctx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);

    const cols = 8;
    const rows = 4;
    const cellW = atlasCanvas.width / cols; // 128
    const cellH = atlasCanvas.height / rows; // 128

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 84px "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

    for (let i = 0; i < 32; i++) {
      const ch = ATLAS_PHRASE[i];
      if (!ch || ch === ' ') continue;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = col * cellW + cellW * 0.5;
      const y = row * cellH + cellH * 0.53;

      // Лёгкое внутреннее свечение прямо в глифе для объёмности
      ctx.save();
      ctx.shadowColor = 'rgba(255, 255, 255, 0.85)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(ch, x, y);
      ctx.shadowBlur = 0;
      ctx.fillText(ch, x, y);
      ctx.restore();
    }
    return atlasCanvas;
  }

  /* =========================================================================
     5. ПРОЦЕДУРНАЯ 3D-ГЕОМЕТРИЯ МНОГОСЛОЙНОГО ЦВЕТКА (5 ЯРУСОВ, 28 ЛЕПЕСТКОВ)
     ========================================================================= */
  function buildFlowerGeometry() {
    // 5 концентрических ярусов округлых лепестков (как пышная роза / камелия из видео)
    const whorls = [
      // Внутренний венец вокруг центрального сердца
      { count: 5, baseR: 0.16, len: 0.36, halfW: 0.25, tiltClosed: 0.26, tiltOpen: 0.62, zOff: 0.18, cup: 0.24, curl: 0.26, layerNorm: 0.05, phase: 0.15 },
      { count: 5, baseR: 0.21, len: 0.52, halfW: 0.36, tiltClosed: 0.36, tiltOpen: 0.84, zOff: 0.11, cup: 0.25, curl: 0.32, layerNorm: 0.25, phase: 0.78 },
      { count: 6, baseR: 0.25, len: 0.70, halfW: 0.48, tiltClosed: 0.48, tiltOpen: 1.05, zOff: 0.03, cup: 0.24, curl: 0.34, layerNorm: 0.52, phase: 0.28 },
      { count: 6, baseR: 0.27, len: 0.88, halfW: 0.60, tiltClosed: 0.62, tiltOpen: 1.24, zOff: -0.05, cup: 0.21, curl: 0.30, layerNorm: 0.78, phase: 0.82 },
      { count: 6, baseR: 0.28, len: 1.02, halfW: 0.68, tiltClosed: 0.76, tiltOpen: 1.38, zOff: -0.14, cup: 0.17, curl: 0.26, layerNorm: 1.0, phase: 0.36 },
    ];

    const segU = 14;
    const segV = 14;

    const uvs = [];
    const petalA = []; // angle, baseR, len, halfW
    const petalB = []; // tiltClosed, tiltOpen, zOff, layerNorm
    const petalC = []; // cup, curl, seed, petalId
    const indices = [];

    // Сохраняем точки контуров и поверхности для частиц формирования (Этап 1–2)
    const formationTargets = [];

    let vertexOffset = 0;
    let petalId = 0;

    // Детерминированный генератор для естественной органичности лепестков
    const hash = (n) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    for (const w of whorls) {
      for (let p = 0; p < w.count; p++) {
        const seed = hash(petalId * 13.7 + 1.9);
        const angleJitter = (hash(petalId * 29.3) - 0.5) * 0.14;
        const angle = (p / w.count) * Math.PI * 2 + w.phase + angleJitter;
        const len = w.len * (0.95 + seed * 0.10);
        const halfW = w.halfW * (0.95 + hash(petalId * 7.1) * 0.10);
        const zOff = w.zOff + (hash(petalId * 19.4) - 0.5) * 0.025;

        for (let iv = 0; iv <= segV; iv++) {
          const v = iv / segV;
          for (let iu = 0; iu <= segU; iu++) {
            const u = (iu / segU) * 2 - 1;
            uvs.push(u, v);
            petalA.push(angle, w.baseR, len, halfW);
            petalB.push(w.tiltClosed, w.tiltOpen, zOff, w.layerNorm);
            petalC.push(w.cup, w.curl, seed, petalId);

            // Отбираем часть вершин как цели для частиц (контуры и внутренние точки)
            const isEdge = iu === 0 || iu === segU || iv === segV || iv === segV - 1;
            if ((isEdge && (iu + iv) % 2 === 0) || (!isEdge && iv > 2 && iu % 3 === 0 && iv % 3 === 0)) {
              // Приближённые 2D координаты раскрытого лепестка для этапа сборки
              const tipRound = Math.pow(Math.max(0.001, 1 - Math.pow(Math.max(0, (v - 0.52) / 0.48), 2.15)), 0.55);
              const baseTaper = Math.pow(Math.sin(Math.min(v * 1.48, 1) * Math.PI * 0.5), 0.62);
              const wFactor = (0.24 + 0.76 * baseTaper) * tipRound;
              const lx = u * halfW * wFactor;
              const ly = w.baseR + v * len * Math.sin(w.tiltOpen);
              const rx = lx * Math.cos(angle) - ly * Math.sin(angle);
              const ry = lx * Math.sin(angle) + ly * Math.cos(angle);
              formationTargets.push({
                x: rx * 0.67,
                y: ry * 0.67,
                isContour: isEdge ? 1 : 0,
                layer: w.layerNorm,
              });
            }
          }
        }

        const stride = segU + 1;
        for (let iv = 0; iv < segV; iv++) {
          for (let iu = 0; iu < segU; iu++) {
            const a = vertexOffset + iv * stride + iu;
            const b = a + 1;
            const c = a + stride;
            const d = c + 1;
            indices.push(a, b, c, b, d, c);
          }
        }

        vertexOffset += (segU + 1) * (segV + 1);
        petalId += 1;
      }
    }

    return {
      uvs: new Float32Array(uvs),
      petalA: new Float32Array(petalA),
      petalB: new Float32Array(petalB),
      petalC: new Float32Array(petalC),
      indices: new Uint16Array(indices),
      formationTargets,
    };
  }

  /* =========================================================================
     6. WEBGL ШЕЙДЕРЫ
     ========================================================================= */

  // --- PASS 1: 3D ЦВЕТОК В OFFSCREEN TEXTURE ---
  const FLOWER_VERT = `
    precision highp float;

    attribute vec2 aUV;
    attribute vec4 aPetalA; // angle, baseR, len, halfW
    attribute vec4 aPetalB; // tiltClosed, tiltOpen, zOff, layerNorm
    attribute vec4 aPetalC; // cup, curl, seed, petalId

    uniform float uTime;
    uniform float uBloom;
    uniform vec2 uTilt;

    varying vec2 vUV;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying float vLayer;
    varying float vSeed;

    vec3 evalPetal(float u, float v) {
      float angle = aPetalA.x;
      float baseR = aPetalA.y;
      float len = aPetalA.z;
      float halfW = aPetalA.w;

      float tiltClosed = aPetalB.x;
      float tiltOpen = aPetalB.y;
      float zOff = aPetalB.z;
      float layerNorm = aPetalB.w;

      float cup = aPetalC.x;
      float curl = aPetalC.y;
      float seed = aPetalC.z;

      // Плавное живое колыхание каждого лепестка
      float breathe = sin(uTime * 1.15 + seed * 6.2831 + layerNorm * 2.1) * 0.042 * uBloom;
      float wave = sin(uTime * 1.7 + u * 2.2 + seed * 9.0) * 0.024 * v * uBloom;

      // Поэтапное раскрытие: внутренние лепестки раскрываются чуть мягче
      float layerBloom = clamp((uBloom - layerNorm * 0.14) / 0.86, 0.0, 1.0);
      float easedBloom = layerBloom * layerBloom * (3.0 - 2.0 * layerBloom);

      float tilt = mix(tiltClosed, tiltOpen, easedBloom) + breathe;

      // Округлая, пышная форма лепестка розы/пиона
      float tipT = max(0.0, (v - 0.50) / 0.50);
      float tipRound = pow(max(0.001, 1.0 - pow(tipT, 2.15)), 0.54);
      float baseTaper = pow(sin(min(v * 1.48, 1.0) * 1.570796), 0.62);
      float wFactor = (0.24 + 0.76 * baseTaper) * tipRound;

      // Лёгкая природная волнистость верхнего края лепестка
      float tipIndent = 1.0 - 0.045 * exp(-u * u * 10.0) * pow(v, 3.5);

      float lx = u * halfW * wFactor;
      float ly = v * len * tipIndent * (0.42 + 0.58 * easedBloom);

      // Чашеобразный изгиб по ширине и отворот внешнего края (даёт белые блики!)
      float cupZ = -cup * (1.0 - u * u) * sin(v * 2.65) * 0.36;
      float archZ = sin(v * 2.75) * 0.23
                  - pow(max(0.0, v - 0.58) / 0.42, 2.0) * curl * 0.34 * easedBloom;
      float silkRipple = cos(u * 6.8 + seed * 4.0) * 0.016 * v * (1.0 - 0.35 * v);
      float lz = cupZ + archZ + silkRipple + wave;

      // Наклон лепестка от центра наружу
      float st = sin(tilt);
      float ct = cos(tilt);
      float px = lx;
      float py = baseR * (0.55 + 0.45 * easedBloom) + ly * st - lz * ct;
      float pz = ly * ct + lz * st + zOff;

      // Поворот вокруг оси цветка
      float ca = cos(angle);
      float sa = sin(angle);
      vec3 p = vec3(
        px * ca - py * sa,
        px * sa + py * ca,
        pz
      );

      // Общее плавное вращение и покачивание цветка в 3D (Этап 4)
      float rotZ = sin(uTime * 0.34) * 0.14 + uTime * 0.035;
      float rotX = -0.22 + sin(uTime * 0.52) * 0.10 + uTilt.y * 0.24;
      float rotY = cos(uTime * 0.43) * 0.13 + uTilt.x * 0.28;

      // Вращение вокруг Z
      float cz = cos(rotZ), sz = sin(rotZ);
      p.xy = vec2(p.x * cz - p.y * sz, p.x * sz + p.y * cz);

      // Наклон вокруг Y
      float cy = cos(rotY), sy = sin(rotY);
      p.xz = vec2(p.x * cy + p.z * sy, -p.x * sy + p.z * cy);

      // Наклон вокруг X
      float cx = cos(rotX), sx = sin(rotX);
      p.yz = vec2(p.y * cx - p.z * sx, p.y * sx + p.z * cx);

      return p;
    }

    void main() {
      float eps = 0.015;
      vec3 p = evalPetal(aUV.x, aUV.y);
      vec3 pu = evalPetal(min(1.0, aUV.x + eps), aUV.y) - evalPetal(max(-1.0, aUV.x - eps), aUV.y);
      vec3 pv = evalPetal(aUV.x, min(1.0, aUV.y + eps)) - evalPetal(aUV.x, max(0.0, aUV.y - eps));
      vec3 n = normalize(cross(pu, pv) + vec3(0.0, 0.0, 0.0001));

      vUV = aUV;
      vNormal = n;
      vWorldPos = p;
      vLayer = aPetalB.w;
      vSeed = aPetalC.z;

      float camDist = 3.8;
      float persp = camDist / (camDist - p.z);
      float scale = 0.65;

      gl_Position = vec4(p.x * scale * persp, p.y * scale * persp, -p.z * 0.24, 1.0);
    }
  `;

  const FLOWER_FRAG = `
    precision highp float;

    varying vec2 vUV;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying float vLayer;
    varying float vSeed;

    uniform float uTime;

    void main() {
      vec3 N = normalize(vNormal);
      if (!gl_FrontFacing) N = -N;
      vec3 V = vec3(0.0, 0.0, 1.0);

      // Два основных источника света + тёплая нижняя подсветка (палитра как в видео)
      vec3 L1 = normalize(vec3(-0.56 + sin(uTime * 0.4) * 0.12, 0.42, 0.76));
      vec3 L2 = normalize(vec3(0.54, 0.50 + cos(uTime * 0.35) * 0.10, 0.68));
      vec3 L3 = normalize(vec3(0.08, -0.78, 0.58));

      float wrap1 = max((dot(N, L1) + 0.32) / 1.32, 0.0);
      float diff2 = max(dot(N, L2), 0.0);
      float diff3 = max(dot(N, L3), 0.0);

      // Чёткие белые/светло-розовые блики на изгибах лепестков
      vec3 H1 = normalize(L1 + V);
      vec3 H2 = normalize(L2 + V);
      float spec1 = pow(max(dot(N, H1), 0.0), 14.0);
      float spec2 = pow(max(dot(N, H2), 0.0), 18.0);
      float fresnel = pow(max(0.0, 1.0 - abs(dot(N, V))), 2.2);

      // Глубокие тени в основаниях лепестков для чёткого разделения слоёв
      float v = vUV.y;
      float u = abs(vUV.x);
      float baseAO = smoothstep(0.0, 0.46, v);
      float layerAO = 0.62 + 0.38 * (1.0 - vLayer * 0.42);
      float ao = baseAO * layerAO;

      // Маска контура лепестка (используется для Этапа 2 и лёгкой обводки светом)
      float edgeDist = min(1.0 - u, 1.0 - v);
      float contour = 1.0 - smoothstep(0.0, 0.16, edgeDist);

      float light = (wrap1 * 0.72 + diff2 * 0.34 + diff3 * 0.20) * ao;
      light += fresnel * 0.32 * ao + contour * 0.16 * smoothstep(0.18, 0.7, v);

      // Точная цветовая палитра видео: тёмно-малиновый -> насыщенный розовый -> нежно-розовый -> белый
      vec3 colShadow = vec3(0.26, 0.01, 0.11);
      vec3 colMagenta = vec3(0.92, 0.08, 0.44);
      vec3 colHotPink = vec3(1.00, 0.26, 0.60);
      vec3 colSoftPink = vec3(1.00, 0.68, 0.86);
      vec3 colWhite = vec3(1.00, 0.98, 1.00);

      vec3 color = mix(colShadow, colMagenta, smoothstep(0.06, 0.42, light));
      color = mix(color, colHotPink, smoothstep(0.36, 0.74, light));
      color = mix(color, colSoftPink, smoothstep(0.70, 1.02, light));

      float specTotal = (spec1 * 0.95 + spec2 * 0.58) * (0.42 + 0.58 * v) * ao;
      color = mix(color, colWhite, clamp(specTotal * 1.15 + smoothstep(0.96, 1.28, light), 0.0, 1.0));

      // Упаковываем признак контура в alpha [0.5 .. 1.0] (фон = 0.0)
      float packedAlpha = 0.5 + 0.5 * contour;
      gl_FragColor = vec4(color, packedAlpha);
    }
  `;

  // --- PASS 2: СВЕТЯЩАЯСЯ МАТРИЦА КИРИЛЛИЧЕСКИХ СИМВОЛОВ + МЯГКОЕ РОЗОВОЕ СВЕЧЕНИЕ ---
  const QUAD_VERT = `
    precision highp float;
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const MOSAIC_FRAG = `
    precision highp float;

    varying vec2 vUv;

    uniform sampler2D uFlowerTex;
    uniform sampler2D uAtlasTex;
    uniform float uTime;
    uniform vec2 uCenter;
    uniform vec2 uSquareSize;
    uniform float uGridCols;
    uniform float uContourReveal;
    uniform float uFillReveal;
    uniform float uTextReveal;

    float hash21(vec2 p) {
      p = fract(p * vec2(234.34, 435.345));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }

    vec4 sampleFlowerSafe(vec2 uv) {
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        return vec4(0.0);
      }
      return texture2D(uFlowerTex, uv);
    }

    void main() {
      // Переход из экранных координат в локальные координаты квадрата цветка [0..1]
      vec2 fUv = (vUv - uCenter) / uSquareSize + 0.5;

      // За пределами области цветка — абсолютно чистый чёрный фон #000000
      if (fUv.x < -0.15 || fUv.x > 1.15 || fUv.y < -0.15 || fUv.y > 1.15) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      // 1. Мягкое розовое свечение вокруг и внутри лепестков (12-точечное радиальное размытие)
      float glowPulse = 0.86 + 0.14 * sin(uTime * 1.35);
      vec3 glowAcc = vec3(0.0);
      float r1 = 0.022;
      float r2 = 0.052;
      for (int i = 0; i < 6; i++) {
        float ang = float(i) * 1.0471975;
        vec2 dir = vec2(cos(ang), sin(ang));
        vec4 s1 = sampleFlowerSafe(fUv + dir * r1);
        vec4 s2 = sampleFlowerSafe(fUv + dir * r2);
        glowAcc += s1.rgb * step(0.1, s1.a) * 0.65;
        glowAcc += s2.rgb * step(0.1, s2.a) * 0.35;
      }
      glowAcc /= 6.0;

      // Ослабляем ореол плавно к краям, чтобы фон оставался чисто чёрным
      float edgeFade = 1.0 - smoothstep(0.36, 0.54, length(fUv - 0.5));
      float formGlow = clamp(uContourReveal * 0.35 + uFillReveal * 0.65, 0.0, 1.0);
      vec3 halo = glowAcc * vec3(1.05, 0.30, 0.68) * 0.34 * glowPulse * formGlow * edgeFade;

      // 2. Текстовая сетка светящихся кириллических символов (пропорции как в видео)
      vec2 gridDims = vec2(uGridCols, uGridCols * 0.80);
      vec2 gridCoord = fUv * gridDims;
      vec2 cellId = floor(gridCoord);
      vec2 cellUv = fract(gridCoord);

      float h1 = hash21(cellId);
      float h2 = hash21(cellId + 41.7);
      float h3 = hash21(cellId + 113.2);

      // Лёгкое живое микродвижение символов (Этап 4)
      vec2 jitter = vec2(
        sin(uTime * (1.2 + h1 * 1.6) + h2 * 6.283),
        cos(uTime * (1.1 + h2 * 1.5) + h1 * 6.283)
      ) * 0.055;

      vec2 sampleUv = (cellId + 0.5) / gridDims;
      vec4 fl = sampleFlowerSafe(sampleUv);

      vec3 charCol = vec3(0.0);

      if (fl.a > 0.1) {
        float contour = clamp((fl.a - 0.5) * 2.0, 0.0, 1.0);
        float lum = dot(fl.rgb, vec3(0.299, 0.587, 0.114));

        // Этап 2: сначала проявляются контуры лепестков, затем заполняется объём
        float distFromCenter = length(sampleUv - 0.5) * 2.0;
        float contourGate = smoothstep(
          max(0.0, distFromCenter * 0.45 + h1 * 0.35 - 0.2),
          distFromCenter * 0.45 + h1 * 0.35 + 0.12,
          uContourReveal * 1.15
        ) * smoothstep(0.18, 0.65, contour);

        float fillGate = smoothstep(
          max(0.0, distFromCenter * 0.38 + h2 * 0.45 - 0.18),
          distFromCenter * 0.38 + h2 * 0.45 + 0.16,
          uFillReveal * 1.25
        );

        float reveal = clamp(max(contourGate, fillGate), 0.0, 1.0);

        if (reveal > 0.01 && lum > 0.045) {
          // Выбор буквы из 32-символьного атласа так, чтобы в строках читалось «для тебя ... олеся»
          float rowShift = floor(mod(cellId.y * 5.0, 32.0));
          float shimmerStep = floor(uTime * 0.35 + h3 * 12.0) * step(0.92, h1);
          float charIdx = mod(cellId.x + rowShift + shimmerStep, 32.0);
          float aCol = mod(charIdx, 8.0);
          float aRow = floor(charIdx / 8.0);

          // Разный размер символов в зависимости от яркости 3D-поверхности и случайности
          float glyphScale = (0.76 + 0.30 * lum + (h2 - 0.5) * 0.16) * (0.7 + 0.3 * reveal);
          vec2 local = (cellUv - 0.5 + jitter) / max(0.35, glyphScale) + 0.5;

          if (local.x > 0.04 && local.x < 0.96 && local.y > 0.04 && local.y < 0.96) {
            // Переворот Y для корректной ориентации текста из 2D canvas атласа
            vec2 atlasUv = vec2(
              (aCol + local.x) / 8.0,
              (aRow + (1.0 - local.y)) / 4.0
            );
            float glyphAlpha = texture2D(uAtlasTex, atlasUv).a;

            // Живое мерцание и отдельные особо яркие символы
            float twinkle = 0.78 + 0.22 * sin(uTime * (1.8 + h1 * 3.4) + h2 * 6.283);
            float starGlint = pow(max(0.0, sin(uTime * 2.3 + h3 * 25.0)), 8.0) * step(0.80, h3);

            float brightness = (0.72 + 0.65 * lum) * twinkle + starGlint * 0.65;
            vec3 tinted = mix(fl.rgb, vec3(1.0, 0.96, 0.99), starGlint * 0.55);

            // Усиление контраста белых бликов как в оригинале
            tinted = pow(max(tinted, vec3(0.001)), vec3(0.92)) * brightness;

            charCol = tinted * glyphAlpha * reveal * smoothstep(0.045, 0.18, lum);
          }
        }
      }

      // 3. Деликатное «окно» в центре цветка под надпись «Я ТЕБЯ ЛЮБЛЮ, ОЛЕСЯ»
      // Частицы вокруг надписи не перекрывают текст, а лепестки красиво обрамляют его
      vec2 centerDelta = (fUv - vec2(0.5, 0.5)) / vec2(0.255, 0.132);
      float cDist = length(centerDelta);
      float textClearMask = smoothstep(0.60, 1.24, cDist);
      float centerFactor = mix(1.0, textClearMask, uTextReveal);

      charCol *= centerFactor;
      halo *= mix(1.0, 0.35 + 0.65 * textClearMask, uTextReveal);

      vec3 finalColor = halo + charCol;
      gl_FragColor = vec4(finalColor, 1.0);
    }
  `;

  // --- PASS 3: ЧАСТИЦЫ ФОРМИРОВАНИЯ (ЭТАП 1–2) И ПАРЯЩИЕ БУКВЫ ВОКРУГ (ЭТАП 4) ---
  const PARTICLE_VERT = `
    precision highp float;

    attribute vec2 aTarget;   // конечная позиция на лепестках [-1..1]
    attribute vec2 aStart;    // стартовая рассеянная позиция [-1.6..1.6]
    attribute vec4 aMeta;     // x: glyphIdx, y: delay, z: size, w: type (0=contour, 1=fill, 2=ambient)

    uniform float uTime;
    uniform float uAssembly;
    uniform float uFormFade;
    uniform float uTextReveal;
    uniform vec2 uCenter;
    uniform vec2 uSquareSize;
    uniform float uDpr;
    uniform vec2 uTilt;

    varying float vGlyph;
    varying float vAlpha;
    varying float vColorMix;

    void main() {
      float glyphIdx = aMeta.x;
      float delay = aMeta.y;
      float baseSize = aMeta.z;
      float pType = aMeta.w;

      vec2 pNorm = vec2(0.0);
      float alpha = 0.0;
      float colorMix = fract(glyphIdx * 0.37 + delay * 1.9);

      if (pType < 1.5) {
        // Частицы формирования (сначала контуры pType=0, потом наполнение pType=1)
        float startAt = pType < 0.5 ? delay * 0.25 : 0.22 + delay * 0.35;
        float t = clamp((uAssembly - startAt) / 0.52, 0.0, 1.0);
        // Плавное замедление при подлёте (easeOutCubic)
        float e = 1.0 - pow(1.0 - t, 3.0);

        // Спиральная траектория сборки
        float swirl = (1.0 - e) * 1.65 * (pType < 0.5 ? 1.0 : -0.8);
        float cs = cos(swirl), ss = sin(swirl);
        vec2 offset = aStart - aTarget;
        vec2 rotatedOffset = vec2(offset.x * cs - offset.y * ss, offset.x * ss + offset.y * cs);
        pNorm = aTarget + rotatedOffset * (1.0 - e);

        float appear = smoothstep(0.0, 0.18, t);
        float twinkle = 0.72 + 0.28 * sin(uTime * 4.2 + delay * 20.0);
        alpha = appear * uFormFade * twinkle * (pType < 0.5 ? 0.95 : 0.78);
      } else {
        // Бесконечно парящие розовые частицы вокруг цветка (Этап 4)
        float angle = delay * 6.28318 + uTime * (0.06 + fract(glyphIdx * 0.13) * 0.08);
        float radius = 0.74 + fract(delay * 7.3) * 0.44 + sin(uTime * 0.7 + delay * 12.0) * 0.06;
        pNorm = vec2(
          cos(angle) * radius + sin(uTime * 0.5 + delay * 9.0) * 0.05,
          sin(angle) * radius + cos(uTime * 0.45 + delay * 11.0) * 0.05
        );
        pNorm += uTilt * 0.06;

        float twinkle = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(uTime * (1.4 + fract(delay * 5.1) * 2.2) + delay * 18.0), 2.0);
        float showAmbient = smoothstep(0.25, 1.0, uAssembly);
        alpha = showAmbient * twinkle * 0.55;
      }

      // Не перекрываем центральную надпись «Я ТЕБЯ ЛЮБЛЮ, ОЛЕСЯ»
      vec2 fUv = pNorm * 0.5 + 0.5;
      vec2 cDelta = (fUv - vec2(0.5, 0.5)) / vec2(0.27, 0.145);
      float avoidCenter = smoothstep(0.70, 1.25, length(cDelta));
      alpha *= mix(1.0, avoidCenter, uTextReveal);

      vec2 sUv = uCenter + pNorm * 0.5 * uSquareSize;
      vec2 ndc = sUv * 2.0 - 1.0;

      gl_Position = vec4(ndc, 0.0, 1.0);
      gl_PointSize = clamp(baseSize * uDpr * (uSquareSize.x * 2.6 + 0.35), 7.0, 34.0);

      vGlyph = glyphIdx;
      vAlpha = alpha;
      vColorMix = colorMix;
    }
  `;

  const PARTICLE_FRAG = `
    precision highp float;

    uniform sampler2D uAtlasTex;

    varying float vGlyph;
    varying float vAlpha;
    varying float vColorMix;

    void main() {
      if (vAlpha < 0.01) discard;

      float idx = floor(mod(vGlyph, 32.0));
      float col = mod(idx, 8.0);
      float row = floor(idx / 8.0);

      vec2 uv = vec2(
        (col + gl_PointCoord.x) / 8.0,
        (row + gl_PointCoord.y) / 4.0
      );

      float g = texture2D(uAtlasTex, uv).a;
      if (g < 0.05) discard;

      vec3 deepPink = vec3(1.0, 0.16, 0.56);
      vec3 softPink = vec3(1.0, 0.68, 0.86);
      vec3 pureWhite = vec3(1.0, 0.98, 1.0);

      vec3 color = mix(deepPink, softPink, smoothstep(0.15, 0.78, vColorMix));
      color = mix(color, pureWhite, smoothstep(0.80, 0.98, vColorMix));

      gl_FragColor = vec4(color, g * vAlpha);
    }
  `;

  /* =========================================================================
     7. WEBGL ДВИЖОК
     ========================================================================= */
  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  function createWebGLEngine() {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) return null;

    const flowerProg = createProgram(gl, FLOWER_VERT, FLOWER_FRAG);
    const mosaicProg = createProgram(gl, QUAD_VERT, MOSAIC_FRAG);
    const particleProg = createProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);
    if (!flowerProg || !mosaicProg || !particleProg) return null;

    // --- 1. Offscreen FBO (512x512 POT) ---
    const FBO_SIZE = 512;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    const flowerTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, flowerTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FBO_SIZE, FBO_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, flowerTex, 0);

    const depthBuf = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuf);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, FBO_SIZE, FBO_SIZE);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuf);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // --- 2. Атлас кириллических символов ---
    const atlasCanvas = createGlyphAtlasCanvas();
    const atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // --- 3. Буферы 3D цветка ---
    const geom = buildFlowerGeometry();
    const makeBuf = (target, data) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return b;
    };

    const flowerBufs = {
      uv: makeBuf(gl.ARRAY_BUFFER, geom.uvs),
      petalA: makeBuf(gl.ARRAY_BUFFER, geom.petalA),
      petalB: makeBuf(gl.ARRAY_BUFFER, geom.petalB),
      petalC: makeBuf(gl.ARRAY_BUFFER, geom.petalC),
      idx: makeBuf(gl.ELEMENT_ARRAY_BUFFER, geom.indices),
      count: geom.indices.length,
    };

    // --- 4. Полноэкранный квад для Pass 2 ---
    const quadBuf = makeBuf(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1])
    );

    // --- 5. Частицы сборки и парящие частицы (Pass 3) ---
    const targets = geom.formationTargets;
    const maxFormParticles = state.isMobile ? 750 : 1200;
    const ambientCount = state.isMobile ? 95 : 145;
    const step = Math.max(1, Math.floor(targets.length / maxFormParticles));

    const pTargets = [];
    const pStarts = [];
    const pMeta = [];

    for (let i = 0; i < targets.length; i += step) {
      const t = targets[i];
      const ang = Math.random() * Math.PI * 2;
      const dist = 0.85 + Math.random() * 0.95;
      pTargets.push(t.x, t.y);
      pStarts.push(Math.cos(ang) * dist, Math.sin(ang) * dist);
      pMeta.push(
        Math.floor(Math.random() * 32),
        Math.random(),
        t.isContour ? 9.5 + Math.random() * 5.0 : 8.0 + Math.random() * 4.5,
        t.isContour ? 0 : 1
      );
    }

    for (let i = 0; i < ambientCount; i++) {
      pTargets.push(0, 0);
      pStarts.push(0, 0);
      pMeta.push(
        Math.floor(Math.random() * 32),
        Math.random(),
        8.5 + Math.random() * 6.5,
        2
      );
    }

    const particleBufs = {
      target: makeBuf(gl.ARRAY_BUFFER, new Float32Array(pTargets)),
      start: makeBuf(gl.ARRAY_BUFFER, new Float32Array(pStarts)),
      meta: makeBuf(gl.ARRAY_BUFFER, new Float32Array(pMeta)),
      count: pTargets.length / 2,
    };

    // Локации атрибутов и uniform-переменных
    const locFlower = {
      aUV: gl.getAttribLocation(flowerProg, 'aUV'),
      aPetalA: gl.getAttribLocation(flowerProg, 'aPetalA'),
      aPetalB: gl.getAttribLocation(flowerProg, 'aPetalB'),
      aPetalC: gl.getAttribLocation(flowerProg, 'aPetalC'),
      uTime: gl.getUniformLocation(flowerProg, 'uTime'),
      uBloom: gl.getUniformLocation(flowerProg, 'uBloom'),
      uTilt: gl.getUniformLocation(flowerProg, 'uTilt'),
    };

    const locMosaic = {
      aPos: gl.getAttribLocation(mosaicProg, 'aPos'),
      uFlowerTex: gl.getUniformLocation(mosaicProg, 'uFlowerTex'),
      uAtlasTex: gl.getUniformLocation(mosaicProg, 'uAtlasTex'),
      uTime: gl.getUniformLocation(mosaicProg, 'uTime'),
      uCenter: gl.getUniformLocation(mosaicProg, 'uCenter'),
      uSquareSize: gl.getUniformLocation(mosaicProg, 'uSquareSize'),
      uGridCols: gl.getUniformLocation(mosaicProg, 'uGridCols'),
      uContourReveal: gl.getUniformLocation(mosaicProg, 'uContourReveal'),
      uFillReveal: gl.getUniformLocation(mosaicProg, 'uFillReveal'),
      uTextReveal: gl.getUniformLocation(mosaicProg, 'uTextReveal'),
    };

    const locParticle = {
      aTarget: gl.getAttribLocation(particleProg, 'aTarget'),
      aStart: gl.getAttribLocation(particleProg, 'aStart'),
      aMeta: gl.getAttribLocation(particleProg, 'aMeta'),
      uTime: gl.getUniformLocation(particleProg, 'uTime'),
      uAssembly: gl.getUniformLocation(particleProg, 'uAssembly'),
      uFormFade: gl.getUniformLocation(particleProg, 'uFormFade'),
      uTextReveal: gl.getUniformLocation(particleProg, 'uTextReveal'),
      uCenter: gl.getUniformLocation(particleProg, 'uCenter'),
      uSquareSize: gl.getUniformLocation(particleProg, 'uSquareSize'),
      uDpr: gl.getUniformLocation(particleProg, 'uDpr'),
      uTilt: gl.getUniformLocation(particleProg, 'uTilt'),
      uAtlasTex: gl.getUniformLocation(particleProg, 'uAtlasTex'),
    };

    function bindAttr(buf, loc, size) {
      if (loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }

    function resize() {
      canvas.width = Math.round(state.width * state.dpr);
      canvas.height = Math.round(state.height * state.dpr);
    }

    resize();

    function smoothstep(edge0, edge1, x) {
      const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
      return t * t * (3 - 2 * t);
    }

    function render(elapsedSec) {
      // Плавная интерполяция отклика на касание
      state.pointerX += (state.targetPointerX - state.pointerX) * 0.06;
      state.pointerY += (state.targetPointerY - state.pointerY) * 0.06;

      // Последовательность этапов анимации:
      // Этап 1 (0.0–1.2s): появление «для тебя:» и первых искр
      // Этап 2 (0.8–5.0s): сборка контуров -> заполнение лепестков и раскрытие 3D-цветка
      // Этап 3 (4.7–6.9s): плавное появление «Я ТЕБЯ ЛЮБЛЮ, ОЛЕСЯ» внутри цветка
      // Этап 4 (6.9s–∞): бесконечная живая анимация без скачков
      const assembly = smoothstep(0.6, 3.8, elapsedSec);
      const contourReveal = smoothstep(1.3, 3.2, elapsedSec);
      const fillReveal = smoothstep(2.2, 4.9, elapsedSec);
      const bloom = 0.14 + 0.86 * smoothstep(1.2, 5.1, elapsedSec);
      const formFade = 1.0 - smoothstep(3.4, 5.3, elapsedSec);
      const textReveal = smoothstep(4.6, 6.7, elapsedSec);

      if (!state.messageShown && elapsedSec >= 4.75) {
        state.messageShown = true;
        messageEl.classList.add('is-visible');
        messageEl.setAttribute('aria-hidden', 'false');
        triggerHaptic('soft');
      }

      const centerU = state.cx / state.width;
      const centerV = 1.0 - state.cy / state.height;
      const sqW = state.flowerSize / state.width;
      const sqH = state.flowerSize / state.height;

      // --- PASS 1: Рендер 3D-цветка в текстуру ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, FBO_SIZE, FBO_SIZE);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(flowerProg);
      bindAttr(flowerBufs.uv, locFlower.aUV, 2);
      bindAttr(flowerBufs.petalA, locFlower.aPetalA, 4);
      bindAttr(flowerBufs.petalB, locFlower.aPetalB, 4);
      bindAttr(flowerBufs.petalC, locFlower.aPetalC, 4);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, flowerBufs.idx);

      gl.uniform1f(locFlower.uTime, elapsedSec);
      gl.uniform1f(locFlower.uBloom, bloom);
      gl.uniform2f(locFlower.uTilt, state.pointerX, state.pointerY);

      gl.drawElements(gl.TRIANGLES, flowerBufs.count, gl.UNSIGNED_SHORT, 0);

      // Отключаем лишние атрибуты перед следующим проходом
      gl.disableVertexAttribArray(locFlower.aUV);
      gl.disableVertexAttribArray(locFlower.aPetalA);
      gl.disableVertexAttribArray(locFlower.aPetalB);
      gl.disableVertexAttribArray(locFlower.aPetalC);

      // --- PASS 2: Рендер светящейся буквенной матрицы и розового свечения ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      gl.useProgram(mosaicProg);
      bindAttr(quadBuf, locMosaic.aPos, 2);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, flowerTex);
      gl.uniform1i(locMosaic.uFlowerTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(locMosaic.uAtlasTex, 1);

      gl.uniform1f(locMosaic.uTime, elapsedSec);
      gl.uniform2f(locMosaic.uCenter, centerU, centerV);
      gl.uniform2f(locMosaic.uSquareSize, sqW, sqH);
      gl.uniform1f(locMosaic.uGridCols, state.gridCols);
      gl.uniform1f(locMosaic.uContourReveal, contourReveal);
      gl.uniform1f(locMosaic.uFillReveal, fillReveal);
      gl.uniform1f(locMosaic.uTextReveal, textReveal);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disableVertexAttribArray(locMosaic.aPos);

      // --- PASS 3: Частицы сборки (Этап 1–2) + парящие буквы вокруг (Этап 4) ---
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

      gl.useProgram(particleProg);
      bindAttr(particleBufs.target, locParticle.aTarget, 2);
      bindAttr(particleBufs.start, locParticle.aStart, 2);
      bindAttr(particleBufs.meta, locParticle.aMeta, 4);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(locParticle.uAtlasTex, 0);

      gl.uniform1f(locParticle.uTime, elapsedSec);
      gl.uniform1f(locParticle.uAssembly, assembly);
      gl.uniform1f(locParticle.uFormFade, formFade);
      gl.uniform1f(locParticle.uTextReveal, textReveal);
      gl.uniform2f(locParticle.uCenter, centerU, centerV);
      gl.uniform2f(locParticle.uSquareSize, sqW, sqH);
      gl.uniform1f(locParticle.uDpr, state.dpr);
      gl.uniform2f(locParticle.uTilt, state.pointerX, state.pointerY);

      gl.drawArrays(gl.POINTS, 0, particleBufs.count);

      gl.disableVertexAttribArray(locParticle.aTarget);
      gl.disableVertexAttribArray(locParticle.aStart);
      gl.disableVertexAttribArray(locParticle.aMeta);
    }

    return { render, resize };
  }

  /* =========================================================================
     8. РЕЗЕРВНЫЙ CANVAS 2D РЕНДЕР (ЕСЛИ WEBGL ОТКЛЮЧЁН)
     ========================================================================= */
  function createCanvas2DFallback() {
    const ctx = canvas.getContext('2d');
    const letters = 'длятебяялюблюолеся';
    const particles = [];

    for (let layer = 0; layer < 4; layer++) {
      const petals = 5 + layer;
      for (let p = 0; p < petals; p++) {
        const baseAng = (p / petals) * Math.PI * 2 + layer * 0.48;
        for (let i = 0; i < 65; i++) {
          const u = (Math.random() * 2 - 1);
          const v = Math.random();
          const width = Math.sin(v * Math.PI) * (0.28 + layer * 0.08);
          const r = 0.14 + v * (0.22 + layer * 0.075);
          const a = baseAng + u * width;
          particles.push({
            tx: Math.cos(a) * r,
            ty: Math.sin(a) * r,
            sx: (Math.random() * 2 - 1) * 0.9,
            sy: (Math.random() * 2 - 1) * 0.9,
            ch: letters[Math.floor(Math.random() * letters.length)],
            lum: Math.min(1, 0.35 + v * 0.65 + (1 - Math.abs(u)) * 0.25),
            phase: Math.random() * Math.PI * 2,
          });
        }
      }
    }

    function resize() {
      canvas.width = Math.round(state.width * state.dpr);
      canvas.height = Math.round(state.height * state.dpr);
    }
    resize();

    function render(elapsedSec) {
      if (!state.messageShown && elapsedSec >= 4.7) {
        state.messageShown = true;
        messageEl.classList.add('is-visible');
        messageEl.setAttribute('aria-hidden', 'false');
      }
      ctx.save();
      ctx.scale(state.dpr, state.dpr);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, state.width, state.height);

      const t = Math.min(1, Math.max(0, (elapsedSec - 0.8) / 3.8));
      const e = 1 - Math.pow(1 - t, 3);
      const rot = Math.sin(elapsedSec * 0.4) * 0.12;
      const scale = state.flowerSize;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.max(8, Math.round(scale * 0.024))}px Inter, sans-serif`;

      for (const p of particles) {
        const x0 = p.sx + (p.tx - p.sx) * e;
        const y0 = p.sy + (p.ty - p.sy) * e;
        const rx = x0 * Math.cos(rot) - y0 * Math.sin(rot);
        const ry = x0 * Math.sin(rot) + y0 * Math.cos(rot);
        const sx = state.cx + rx * scale;
        const sy = state.cy + ry * scale;

        // Не перекрывать центр с текстом
        const dx = (sx - state.cx) / (scale * 0.26);
        const dy = (sy - state.cy) / (scale * 0.13);
        const textMask = state.messageShown ? Math.min(1, Math.max(0, (Math.hypot(dx, dy) - 0.65) / 0.5)) : 1;

        const tw = 0.72 + 0.28 * Math.sin(elapsedSec * 2.4 + p.phase);
        const alpha = e * tw * textMask;
        if (alpha < 0.04) continue;

        ctx.fillStyle = p.lum > 0.88
          ? `rgba(255, 245, 252, ${alpha})`
          : `rgba(255, ${Math.round(35 + p.lum * 120)}, ${Math.round(135 + p.lum * 85)}, ${alpha})`;
        ctx.fillText(p.ch, sx, sy);
      }
      ctx.restore();
    }

    return { render, resize };
  }

  /* =========================================================================
     9. ДЕЛИКАТНЫЙ ИНТЕРАКТИВ (ПЛАВНЫЙ НАКЛОН ПРИ КАСАНИИ)
     ========================================================================= */
  function updatePointer(clientX, clientY) {
    state.targetPointerX = ((clientX / state.width) - 0.5) * 2;
    state.targetPointerY = ((clientY / state.height) - 0.5) * 2;
  }

  function resetPointer() {
    state.targetPointerX = 0;
    state.targetPointerY = 0;
  }

  window.addEventListener('pointermove', (e) => updatePointer(e.clientX, e.clientY), { passive: true });
  window.addEventListener('pointerdown', (e) => updatePointer(e.clientX, e.clientY), { passive: true });
  window.addEventListener('pointerup', resetPointer, { passive: true });
  window.addEventListener('pointercancel', resetPointer, { passive: true });
  window.addEventListener('pointerleave', resetPointer, { passive: true });

  /* =========================================================================
     10. ЗАПУСК ПРИЛОЖЕНИЯ
     ========================================================================= */
  initTelegram();
  computeLayout();

  const engine = createWebGLEngine() || createCanvas2DFallback();
  startTopCaptionAnimation();

  function loop(now) {
    const elapsedSec = (now - state.startTime) * 0.001;
    engine.render(elapsedSec);
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
