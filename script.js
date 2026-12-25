(() => {
  const canvas = document.getElementById("ascii-tree");
  if (!canvas) return;

  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  const FONT_FAMILY =
    '"SF Mono", "JetBrains Mono", "Fira Code", ui-monospace, Menlo, Monaco, Consolas, monospace';

  // Low wide panoramic logical grid matching the three-tree layout
  const COLS = 148;
  const ROWS = 62;
  const GROUND_ROW = 54;

  // Smooth ambient frame cap (calm motion looks silky at 30fps with minimal CPU/GPU)
  const TARGET_FPS = 30;
  const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;

  // Quantized color ramps (inspired by canal.py's discrete ink buckets)
  // 0..13  = weeping willow foliage ramp (deep pine -> sage -> moonlit celadon)
  // 14..19 = willow bark ramp (deep umber -> mossy brown -> lit ridge)
  const LEAF_BUCKETS = 14;
  const BARK_BUCKETS = 6;
  const TOTAL_BUCKETS = LEAF_BUCKETS + BARK_BUCKETS;
  const BARK_OFFSET = LEAF_BUCKETS;

  // Character sets tuned for slender cascading weeping willow whips & mossy ground
  const LEAF_DENSE = "w@%#YVxoaesuycrm";
  const LEAF_MID = "oaevusxyrnmf+;";
  const LEAF_SPARSE = ".,:;|ivrue";
  const WHIP_TOP = "yvruaoe|";
  const WHIP_MID = "|!li:;vryu";
  const WHIP_TIP = ".,:;i'|";
  const LEAF_FALL = "vuyir.,-~*";
  const GROUND_FLAT = "-~=_-~=:,.-";
  const GROUND_MOSS = ".,'vuosr/\\";
  const WOOD_CHARS = "|xrX:i/\\yY-~_=";
  const UNIQUE_GLYPHS = Array.from(
    new Set(
      (
        LEAF_DENSE +
        LEAF_MID +
        LEAF_SPARSE +
        WHIP_TOP +
        WHIP_MID +
        WHIP_TIP +
        LEAF_FALL +
        GROUND_FLAT +
        GROUND_MOSS +
        WOOD_CHARS
      ).split("")
    )
  );
  const GLYPH_INDEX = new Map();
  UNIQUE_GLYPHS.forEach((ch, idx) => GLYPH_INDEX.set(ch, idx));

  const PALETTE_RGB = [];
  const PALETTE_CSS = [];

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Deep forest shadow -> moss green -> weeping willow sage -> moonlit celadon
  function sampleWillowColor(heat) {
    const t = clamp(heat, 0, 1);
    let r, g, b;
    if (t < 0.28) {
      const u = t / 0.28;
      r = lerp(24, 52, u);
      g = lerp(52, 98, u);
      b = lerp(34, 60, u);
    } else if (t < 0.6) {
      const u = (t - 0.28) / 0.32;
      r = lerp(52, 102, u);
      g = lerp(98, 162, u);
      b = lerp(60, 96, u);
    } else if (t < 0.85) {
      const u = (t - 0.6) / 0.25;
      r = lerp(102, 168, u);
      g = lerp(162, 218, u);
      b = lerp(96, 148, u);
    } else {
      const u = (t - 0.85) / 0.15;
      r = lerp(168, 224, u);
      g = lerp(218, 246, u);
      b = lerp(148, 206, u);
    }
    return [Math.round(r), Math.round(g), Math.round(b)];
  }

  // Deep weathered willow bark -> mossy olive-brown -> soft moonlit bark edge
  function sampleBarkColor(heat) {
    const t = clamp(heat, 0, 1);
    let r, g, b;
    if (t < 0.5) {
      const u = t / 0.5;
      r = lerp(36, 86, u);
      g = lerp(32, 74, u);
      b = lerp(26, 56, u);
    } else {
      const u = (t - 0.5) / 0.5;
      r = lerp(86, 174, u);
      g = lerp(74, 162, u);
      b = lerp(56, 130, u);
    }
    return [Math.round(r), Math.round(g), Math.round(b)];
  }

  for (let i = 0; i < LEAF_BUCKETS; i++) {
    const heat = 0.06 + (i / (LEAF_BUCKETS - 1)) * 0.94;
    const [r, g, b] = sampleWillowColor(heat);
    PALETTE_RGB.push([r, g, b]);
    PALETTE_CSS.push(`rgb(${r},${g},${b})`);
  }
  for (let i = 0; i < BARK_BUCKETS; i++) {
    const heat = i / (BARK_BUCKETS - 1);
    const [r, g, b] = sampleBarkColor(heat);
    PALETTE_RGB.push([r, g, b]);
    PALETTE_CSS.push(`rgb(${r},${g},${b})`);
  }
  function leafBucket(heat) {
    return Math.round(clamp((heat - 0.06) / 0.94, 0, 1) * (LEAF_BUCKETS - 1));
  }

  function barkBucket(heat) {
    return BARK_OFFSET + Math.round(clamp(heat, 0, 1) * (BARK_BUCKETS - 1));
  }

  function createRng(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createNoise(seed) {
    const rng = createRng(seed);
    const perm = new Uint8Array(512);
    const base = new Uint8Array(256);
    for (let i = 0; i < 256; i++) base[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = base[i];
      base[i] = base[j];
      base[j] = tmp;
    }
    for (let i = 0; i < 512; i++) perm[i] = base[i & 255];

    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const val = (ix, iy) => perm[(perm[ix & 255] + (iy & 255)) & 255] / 255;

    function noise2(x, y) {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const u = fade(fx);
      const v = fade(fy);
      return lerp(
        lerp(val(ix, iy), val(ix + 1, iy), u),
        lerp(val(ix, iy + 1), val(ix + 1, iy + 1), u),
        v
      );
    }

    return function fbm(x, y) {
      return (
        noise2(x, y) * 0.55 +
        noise2(x * 2.07 + 13.1, y * 2.07 + 7.4) * 0.3 +
        noise2(x * 4.21 + 29.7, y * 4.21 + 19.3) * 0.15
      );
    };
  }

  function pickChar(set, rng) {
    return set[Math.floor(rng() * set.length)];
  }

  // Three low, wide weeping willow trees in the same panoramic trio configuration
  const TREE_SPECS = [
    {
      name: "left-willow",
      baseX: 25,
      trunk: {
        pts: [
          [26.2, GROUND_ROW + 0.1],
          [24.4, 48.8],
          [22.0, 43.8],
          [23.2, 39.2],
          [21.4, 35.8],
        ],
        r0: 2.7,
        r1: 1.65,
      },
      roots: [
        { pts: [[23.8, 49.4], [19.8, 52.0], [15.4, GROUND_ROW + 0.3]], r0: 1.6, r1: 0.55 },
        { pts: [[26.8, 49.2], [30.4, 52.0], [34.4, GROUND_ROW + 0.3]], r0: 1.55, r1: 0.55 },
        { pts: [[25.2, 50.2], [24.0, 52.6], [22.0, GROUND_ROW + 0.35]], r0: 1.2, r1: 0.48 },
      ],
      limbs: [
        { pts: [[22.6, 41.2], [16.8, 40.4], [11.8, 37.2], [7.2, 35.0], [3.6, 36.2]], r0: 1.48, r1: 0.38 },
        { pts: [[11.8, 37.2], [8.8, 32.8], [5.8, 31.2]], r0: 0.8, r1: 0.34 },
        { pts: [[22.0, 36.6], [18.4, 32.2], [15.8, 28.0], [12.0, 26.2], [8.4, 27.0]], r0: 1.34, r1: 0.36 },
        { pts: [[21.8, 35.8], [23.8, 30.2], [22.2, 26.0], [25.6, 23.6], [29.8, 24.0]], r0: 1.32, r1: 0.35 },
        { pts: [[23.2, 38.6], [29.0, 36.2], [33.8, 32.2], [37.8, 29.8], [41.0, 30.0]], r0: 1.26, r1: 0.35 },
      ],
      lobes: [
        { x: 23.8, y: 24.8, rx: 11.8, ry: 4.1, w: 0.98, light: 0.08 },
        { x: 12.6, y: 28.2, rx: 11.2, ry: 4.1, w: 0.98, light: 0.1 },
        { x: 7.4, y: 33.8, rx: 7.8, ry: 3.6, w: 0.9, light: 0.08 },
        { x: 33.4, y: 28.8, rx: 10.2, ry: 3.9, w: 0.92, light: 0.08 },
      ],
      cutouts: [
        { x: 21.8, y: 35.8, rx: 6.2, ry: 3.8, s: 0.85 },
        { x: 14.0, y: 36.6, rx: 3.6, ry: 2.6, s: 0.52 },
      ],
      // Long graceful vertical willow whips cascading almost to the mossy ground!
      curtainBands: [
        { x0: 2.8, x1: 12.2, yTop: 32.0, minLen: 12, maxLen: 21, density: 0.78 },
        { x0: 9.2, x1: 19.6, yTop: 26.8, minLen: 14, maxLen: 25, density: 0.76 },
        { x0: 26.2, x1: 35.8, yTop: 25.0, minLen: 14, maxLen: 24, density: 0.7 },
        { x0: 33.0, x1: 42.2, yTop: 28.2, minLen: 12, maxLen: 21, density: 0.74 },
      ],
    },
    {
      name: "center-willow",
      baseX: 74,
      trunk: {
        pts: [
          [74.0, GROUND_ROW + 0.1],
          [75.4, 49.0],
          [74.2, 43.4],
          [73.0, 38.2],
          [73.4, 35.2],
        ],
        r0: 3.9,
        r1: 2.55,
      },
      roots: [
        { pts: [[70.8, 49.6], [65.2, 52.2], [58.8, GROUND_ROW + 0.4]], r0: 2.25, r1: 0.68 },
        { pts: [[77.2, 49.4], [82.6, 52.2], [89.0, GROUND_ROW + 0.4]], r0: 2.3, r1: 0.68 },
        { pts: [[73.2, 50.6], [70.8, 52.8], [68.2, GROUND_ROW + 0.45]], r0: 1.55, r1: 0.58 },
        { pts: [[76.0, 50.6], [78.4, 52.8], [81.0, GROUND_ROW + 0.45]], r0: 1.5, r1: 0.58 },
      ],
      limbs: [
        // Wide horizontal left arm (provides a sturdy flat perch around x=54..66, y=34!)
        { pts: [[72.2, 37.6], [63.5, 36.2], [53.2, 34.0], [41.5, 30.8], [31.2, 28.0]], r0: 1.95, r1: 0.42 },
        { pts: [[50.4, 32.8], [44.2, 26.2], [36.8, 22.0]], r0: 1.08, r1: 0.36 },
        { pts: [[39.6, 30.0], [33.4, 32.2], [28.6, 33.8]], r0: 0.72, r1: 0.3 },
        // Wide low-spreading left-center scaffold
        { pts: [[72.4, 35.8], [64.4, 29.8], [57.2, 23.8], [49.4, 18.6], [43.2, 16.4]], r0: 1.72, r1: 0.38 },
        { pts: [[57.2, 23.8], [49.6, 22.4], [43.4, 21.0]], r0: 0.9, r1: 0.34 },
        // Broad central leader fanning wide
        { pts: [[73.4, 35.2], [71.8, 28.0], [74.6, 22.2], [71.6, 16.4], [69.0, 13.4]], r0: 1.65, r1: 0.36 },
        { pts: [[74.4, 22.4], [81.6, 17.6], [88.4, 14.8]], r0: 1.05, r1: 0.34 },
        // Wide low-spreading right-center scaffold
        { pts: [[74.4, 35.6], [82.6, 29.6], [90.2, 23.8], [98.0, 19.2], [104.2, 17.0]], r0: 1.72, r1: 0.38 },
        { pts: [[90.2, 23.8], [98.4, 22.6], [104.8, 21.4]], r0: 0.92, r1: 0.34 },
        // Huge far-reaching horizontal right primary arm
        { pts: [[74.4, 34.4], [86.0, 32.8], [96.6, 29.4], [107.6, 27.6], [116.8, 26.8]], r0: 1.88, r1: 0.42 },
        { pts: [[96.6, 29.4], [104.2, 32.0], [110.2, 33.8]], r0: 0.78, r1: 0.32 },
      ],
      // Wide weeping willow dome crown
      lobes: [
        { x: 73.5, y: 15.0, rx: 21.5, ry: 5.8, w: 1.1, light: 0.06 },
        { x: 52.0, y: 18.0, rx: 20.0, ry: 6.0, w: 1.06, light: 0.02 },
        { x: 96.0, y: 18.6, rx: 20.0, ry: 6.0, w: 1.06, light: 0.04 },
        { x: 38.5, y: 24.2, rx: 16.5, ry: 5.6, w: 1.02, light: 0.0 },
        { x: 109.5, y: 24.6, rx: 16.5, ry: 5.6, w: 1.02, light: 0.04 },
        { x: 73.5, y: 22.6, rx: 22.5, ry: 5.8, w: 1.0, light: -0.02 },
        { x: 55.5, y: 25.8, rx: 15.0, ry: 4.4, w: 0.88, light: -0.04 },
        { x: 91.5, y: 26.6, rx: 16.0, ry: 4.8, w: 0.92, light: -0.02 },
        { x: 31.2, y: 29.2, rx: 10.6, ry: 4.2, w: 0.9, light: 0.02 },
        { x: 116.5, y: 29.4, rx: 10.8, ry: 4.2, w: 0.9, light: 0.04 },
      ],
      cutouts: [
        { x: 73.2, y: 33.4, rx: 8.6, ry: 4.2, s: 1.0 },
        { x: 60.5, y: 31.8, rx: 8.2, ry: 5.2, s: 1.15 },
        { x: 88.2, y: 32.8, rx: 5.2, ry: 2.8, s: 0.72 },
      ],
      // Sweeping cascading willow curtains framing the center hero
      curtainBands: [
        { x0: 27.0, x1: 39.5, yTop: 26.5, minLen: 14, maxLen: 24, density: 0.8 },
        { x0: 38.0, x1: 50.8, yTop: 22.5, minLen: 13, maxLen: 23, density: 0.74 },
        { x0: 78.5, x1: 93.5, yTop: 24.5, minLen: 12, maxLen: 22, density: 0.72 },
        { x0: 92.5, x1: 107.0, yTop: 22.8, minLen: 14, maxLen: 25, density: 0.78 },
        { x0: 106.0, x1: 118.5, yTop: 26.2, minLen: 14, maxLen: 24, density: 0.78 },
      ],
    },
    {
      name: "right-willow",
      baseX: 123,
      trunk: {
        pts: [
          [122.0, GROUND_ROW + 0.1],
          [124.2, 49.0],
          [126.4, 44.0],
          [124.8, 39.6],
          [126.8, 36.4],
        ],
        r0: 2.6,
        r1: 1.58,
      },
      roots: [
        { pts: [[119.6, 49.6], [116.0, 52.2], [112.0, GROUND_ROW + 0.3]], r0: 1.5, r1: 0.52 },
        { pts: [[124.6, 49.4], [128.4, 52.2], [133.0, GROUND_ROW + 0.3]], r0: 1.55, r1: 0.52 },
      ],
      limbs: [
        { pts: [[125.0, 40.4], [119.6, 37.6], [115.2, 34.0], [111.0, 32.6]], r0: 1.24, r1: 0.35 },
        { pts: [[126.0, 37.2], [123.0, 31.8], [120.4, 27.6], [117.2, 26.2]], r0: 1.26, r1: 0.35 },
        { pts: [[126.8, 36.4], [130.0, 31.2], [132.8, 27.2], [137.0, 27.0]], r0: 1.32, r1: 0.36 },
        { pts: [[125.8, 40.0], [131.8, 37.6], [137.2, 34.8], [142.8, 34.8]], r0: 1.42, r1: 0.38 },
        { pts: [[137.2, 34.8], [140.4, 31.0], [143.6, 30.6]], r0: 0.76, r1: 0.32 },
      ],
      lobes: [
        { x: 126.2, y: 26.2, rx: 11.8, ry: 4.1, w: 0.98, light: 0.08 },
        { x: 136.4, y: 29.8, rx: 10.2, ry: 3.9, w: 0.96, light: 0.1 },
        { x: 117.0, y: 31.0, rx: 9.2, ry: 3.8, w: 0.9, light: 0.08 },
      ],
      cutouts: [
        { x: 126.2, y: 36.6, rx: 5.4, ry: 3.4, s: 0.8 },
        { x: 135.0, y: 36.8, rx: 3.6, ry: 2.5, s: 0.5 },
      ],
      curtainBands: [
        { x0: 112.5, x1: 122.0, yTop: 29.4, minLen: 12, maxLen: 21, density: 0.72 },
        { x0: 127.8, x1: 137.0, yTop: 26.6, minLen: 14, maxLen: 24, density: 0.76 },
        { x0: 135.8, x1: 145.6, yTop: 29.8, minLen: 13, maxLen: 23, density: 0.8 },
      ],
    },
  ];


  function generateGroveData() {
    const rng = createRng(9311);
    const fbm = createNoise(16421);

    const woodStrength = new Float32Array(COLS * ROWS);
    const woodAngle = new Float32Array(COLS * ROWS);
    const woodEdge = new Float32Array(COLS * ROWS);
    const leafDensity = new Float32Array(COLS * ROWS);
    const leafLightBias = new Float32Array(COLS * ROWS);

    const idx = (x, y) => y * COLS + x;

    function drawLimb(pts, r0, r1, knotSwelling = 0.08) {
      const segs = pts.length - 1;
      for (let s = 0; s < segs; s++) {
        const [x0, y0] = pts[s];
        const [x1, y1] = pts[s + 1];
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const segLen = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(8, Math.ceil(segLen * 3.5));
        const ang = Math.atan2(y1 - y0, x1 - x0);

        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const t = lerp(t0, t1, u);
          const x = lerp(x0, x1, u);
          const y = lerp(y0, y1, u);
          const knuckle =
            s > 0 && u < 0.22 ? Math.sin((1 - u / 0.22) * Math.PI * 0.5) * knotSwelling : 0;
          const r = lerp(r0, r1, Math.pow(t, 0.85)) + knuckle;

          const minX = Math.max(0, Math.floor(x - r - 1));
          const maxX = Math.min(COLS - 1, Math.ceil(x + r + 1));
          const minY = Math.max(0, Math.floor(y - r - 1));
          const maxY = Math.min(ROWS - 1, Math.ceil(y + r + 1));

          for (let py = minY; py <= maxY; py++) {
            for (let px = minX; px <= maxX; px++) {
              const dist = Math.hypot((px - x) * 0.92, (py - y) * 1.08);
              if (dist <= r) {
                const k = idx(px, py);
                const strength = 1 - dist / (r + 0.001);
                if (strength > woodStrength[k]) {
                  woodStrength[k] = strength;
                  woodAngle[k] = ang;
                  woodEdge[k] = px < x ? clamp((x - px) / (r + 0.01), 0, 1) : 0;
                }
              }
            }
          }
        }
      }
    }

    // 1. Stamp willow trunks, buttress roots & arching limbs
    for (const tree of TREE_SPECS) {
      drawLimb(tree.trunk.pts, tree.trunk.r0, tree.trunk.r1, 0.14);
      for (const rt of tree.roots) {
        drawLimb(rt.pts, rt.r0, rt.r1, 0.07);
      }
      for (const limb of tree.limbs) {
        drawLimb(limb.pts, limb.r0, limb.r1, 0.09);
      }
    }

    // 2. Populate weeping willow dome densities
    for (let y = 0; y < GROUND_ROW - 4; y++) {
      for (let x = 0; x < COLS; x++) {
        let best = 0;
        let bestLight = 0;
        for (const tree of TREE_SPECS) {
          let d = 0;
          let localLight = 0;
          for (let i = 0; i < tree.lobes.length; i++) {
            const l = tree.lobes[i];
            const nx = (x - l.x) / l.rx;
            const ny = (y - l.y) / l.ry;
            const q = nx * nx + ny * ny;
            if (q < 1.32) {
              const val = Math.pow(Math.max(0, 1 - q / 1.2), 1.28) * l.w;
              if (val > d) {
                d = val;
                localLight = l.light || 0;
              }
            }
          }
          if (d <= 0.02) continue;

          const n = fbm(x * 0.17, y * 0.2);
          const fine = fbm(x * 0.48 + 40, y * 0.48 + 12);
          let density = d + (n - 0.48) * 0.56 + (fine - 0.5) * 0.24;

          for (let i = 0; i < tree.cutouts.length; i++) {
            const c = tree.cutouts[i];
            const nx = (x - c.x) / c.rx;
            const ny = (y - c.y) / c.ry;
            const q = nx * nx + ny * ny;
            if (q < 1) {
              density -= (1 - q) * c.s;
            }
          }

          if (density > best) {
            best = density;
            bestLight = localLight;
          }
        }

        if (best > 0.23) {
          const k = idx(x, y);
          leafDensity[k] = clamp(best, 0, 1.15);
          leafLightBias[k] = bestLight;
        }
      }
    }

    function pickWoodChar(angle, strength, edge, y, x) {
      const a = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
      const deg = (a * 180) / Math.PI;
      const r = rng();
      // Deep vertical furrowed willow bark texture on the sturdy central trunk
      if (y >= 36 && Math.abs(x - 74) < 5 && r < 0.34) {
        return pickChar("|/\\x:", rng);
      }
      if (strength > 0.55 && r < 0.38) return pickChar("|xrX:i", rng);
      if (deg > 66 && deg < 114) return pickChar(edge > 0.45 ? "|/r:x" : "|\\r/:", rng);
      const norm = Math.atan2(Math.sin(angle), Math.cos(angle));
      if ((norm >= 0.25 && norm <= 1.25) || (norm <= -1.9 && norm >= -2.9)) {
        return pickChar("\\yxr|", rng);
      }
      if ((norm <= -0.25 && norm >= -1.25) || (norm >= 1.9 && norm <= 2.9)) {
        return pickChar("/rxY|", rng);
      }
      return pickChar("-~_=r", rng);
    }

    const staticWoodCells = [];
    const foliageCells = [];
    const canopySpawnCells = [];

    for (let y = 0; y < GROUND_ROW + 1; y++) {
      for (let x = 0; x < COLS; x++) {
        const k = idx(x, y);
        const ws = woodStrength[k];
        const ld = leafDensity[k];

        const showWood =
          ws > 0.08 &&
          (y > 29 ||
            (y > 20 && (ld < 0.66 || (ws > 0.4 && rng() < 0.78))) ||
            (y <= 20 && ld < 0.52));

        if (showWood) {
          const ch = pickWoodChar(woodAngle[k], ws, woodEdge[k], y, x);
          const heightNorm = clamp((GROUND_ROW - y) / 48, 0, 1);
          const warmEdge = woodEdge[k] * 0.32;
          const baseHeat = clamp(
            0.16 + ws * 0.24 + warmEdge + heightNorm * 0.12 + (rng() - 0.5) * 0.12,
            0.05,
            0.94
          );
          staticWoodCells.push({
            x,
            y,
            glyph: GLYPH_INDEX.get(ch) ?? 0,
            bucket: barkBucket(baseHeat),
            alpha: clamp(0.76 + ws * 0.24, 0.7, 1),
            baseHeat,
            isBark: true,
          });
          continue;
        }

        if (ld > 0.23) {
          const keepProb = ld < 0.39 ? (ld - 0.19) * 3.1 : ld < 0.58 ? 0.8 : 0.94;
          if (rng() > keepProb) continue;

          let ch;
          if (ld > 0.74) ch = pickChar(LEAF_DENSE, rng);
          else if (ld > 0.48) ch = pickChar(LEAF_MID, rng);
          else ch = pickChar(LEAF_SPARSE, rng);

          const heightBias = clamp((42 - y) / 36, 0, 1);
          const rimHighlight = Math.max(0, 1 - Math.abs(ld - 0.72) * 2.2) * 0.14;
          const baseHeat = clamp(
            0.2 +
              ld * 0.48 +
              heightBias * 0.2 +
              rimHighlight +
              leafLightBias[k] +
              (rng() - 0.5) * 0.18,
            0.14,
            1.0
          );

          foliageCells.push({
            x,
            y,
            glyph: GLYPH_INDEX.get(ch) ?? 0,
            bucket: leafBucket(baseHeat),
            alpha: clamp(0.46 + ld * 0.54, 0.38, 1),
            baseHeat,
            shimmer: ld > 0.44 && rng() < 0.14,
            phase: rng() * Math.PI * 2,
            shimmerSpeed: 0.7 + rng() * 0.9,
            isBark: false,
          });

          if (y >= 16 && y <= 40 && (ld < 0.78 || y > 26) && rng() < 0.24) {
            canopySpawnCells.push({
              x,
              y,
              bucket: leafBucket(clamp(baseHeat + 0.14, 0.5, 1)),
            });
          }
        }
      }
    }

    // 3. Long graceful weeping willow curtains (signature slender vertical whips!)
    for (const tree of TREE_SPECS) {
      for (const band of tree.curtainBands) {
        for (let x = Math.round(band.x0); x <= Math.round(band.x1); x++) {
          if (x < 1 || x >= COLS - 1) continue;
          if (rng() > band.density) continue;

          const edgeDist = Math.min(x - band.x0, band.x1 - x) / Math.max(1, (band.x1 - band.x0) * 0.5);
          const arch = 0.65 + 0.35 * clamp(edgeDist, 0, 1);
          const strandLen = Math.round(
            lerp(band.minLen, band.maxLen, rng()) * arch * (0.76 + fbm(x * 0.35, band.yTop * 0.2) * 0.48)
          );
          const startY = Math.round(band.yTop + (rng() - 0.5) * 2.6);

          for (let step = 0; step < strandLen; step++) {
            const y = startY + step;
            if (y < 4 || y >= GROUND_ROW - 1) break;
            const k = idx(x, y);
            // Let sturdy dark trunks/limbs peek clearly through the hanging whips
            if (woodStrength[k] > 0.3 && rng() < 0.88) continue;

            const t = step / Math.max(1, strandLen - 1);
            if (t > 0.45 && rng() < 0.12 + t * 0.18) continue;

            const ch =
              t < 0.22
                ? pickChar(WHIP_TOP, rng)
                : t < 0.78
                ? pickChar(WHIP_MID, rng)
                : pickChar(WHIP_TIP, rng);

            const baseHeat = clamp(0.42 + (1 - t) * 0.38 + (rng() - 0.5) * 0.16, 0.22, 0.94);
            const alpha = clamp(0.86 - t * 0.44 + (rng() - 0.5) * 0.12, 0.28, 0.96);

            foliageCells.push({
              x,
              y,
              glyph: GLYPH_INDEX.get(ch) ?? 0,
              bucket: leafBucket(baseHeat),
              alpha,
              baseHeat,
              shimmer: rng() < 0.1,
              phase: rng() * Math.PI * 2,
              shimmerSpeed: 0.65 + rng() * 0.85,
              isBark: false,
            });

            if (t > 0.62 && rng() < 0.22) {
              canopySpawnCells.push({
                x,
                y,
                bucket: leafBucket(clamp(baseHeat + 0.16, 0.52, 1)),
              });
            }
          }
        }
      }
    }

    // 4. Mossy bank / fallen willow leaf carpet under the three trees
    const groundCells = [];
    for (let y = GROUND_ROW - 1; y < ROWS; y++) {
      const depth = (y - (GROUND_ROW - 1)) / (ROWS - (GROUND_ROW - 1));
      for (let x = 0; x < COLS; x++) {
        let treeLight = 0;
        for (const tree of TREE_SPECS) {
          const dist = Math.abs(x - tree.baseX) / 29;
          const glow = Math.max(0, Math.cos(clamp(dist, 0, 1) * Math.PI * 0.5));
          if (glow > treeLight) treeLight = glow;
        }
        const density =
          (0.3 + treeLight * 0.78) * (1 - depth * 0.92) * (0.72 + fbm(x * 0.22, y * 0.55) * 0.48);

        const rowBoost = y <= GROUND_ROW + 1 ? 1.16 : y <= GROUND_ROW + 3 ? 0.92 : 0.42;
        if (rng() > density * rowBoost) continue;

        const isFlat = rng() < 0.56 || depth > 0.42;
        const ch = isFlat ? pickChar(GROUND_FLAT, rng) : pickChar(GROUND_MOSS, rng);
        const baseHeat = clamp(
          0.16 + treeLight * 0.46 * (1 - depth * 0.72) + (rng() - 0.5) * 0.18,
          0.08,
          0.8
        );
        groundCells.push({
          x,
          y,
          glyph: GLYPH_INDEX.get(ch) ?? 0,
          bucket: leafBucket(baseHeat),
          alpha: clamp(
            0.18 + (1 - depth) * 0.68 * (0.3 + treeLight * 0.7) + rng() * 0.16,
            0.1,
            0.9
          ),
          baseHeat,
          isBark: false,
        });
      }
    }

    const shimmerCells = foliageCells.filter((c) => c.shimmer);

    return {
      staticWoodCells,
      foliageCells,
      shimmerCells,
      canopySpawnCells,
      groundCells,
    };
  }

  const {
    staticWoodCells,
    foliageCells,
    shimmerCells,
    canopySpawnCells,
    groundCells,
  } = generateGroveData();

  // Cached offscreen layers (built once per resize — ultra-lightweight!)
  const atlasCanvas = document.createElement("canvas");
  const bgCanvas = document.createElement("canvas");
  const staticTreeCanvas = document.createElement("canvas");
  const bloomCanvas = document.createElement("canvas");
  const leafGlowCanvas = document.createElement("canvas");

  // Falling slender willow leaves
  const leafRng = createRng(74219);
  const fallingLeaves = [];
  const TARGET_FALLING = 38;
  const FALL_GLYPHS = LEAF_FALL.split("").map((ch) => GLYPH_INDEX.get(ch) ?? 0);

  function spawnLeaf(customOrigin = null) {
    if (!canopySpawnCells.length) return;
    const src =
      customOrigin ||
      canopySpawnCells[Math.floor(leafRng() * canopySpawnCells.length)];
    fallingLeaves.push({
      x: src.x + (leafRng() - 0.5) * 2.2,
      y: src.y + (leafRng() - 0.5) * 1.4,
      vx: 0.35 + leafRng() * 1.05,
      vy: 1.25 + leafRng() * 1.95,
      swayAmp: 1.1 + leafRng() * 2.6,
      swayFreq: 0.55 + leafRng() * 1.05,
      phase: leafRng() * Math.PI * 2,
      glyph: FALL_GLYPHS[Math.floor(leafRng() * FALL_GLYPHS.length)],
      bucket: src.bucket,
      alpha: 0.62 + leafRng() * 0.36,
      life: 0,
      maxLife: 10 + leafRng() * 12,
      flickerSpeed: 1.4 + leafRng() * 2.1,
    });
  }

  for (let i = 0; i < TARGET_FALLING; i++) {
    spawnLeaf();
    const l = fallingLeaves[fallingLeaves.length - 1];
    l.y = Math.min(GROUND_ROW - 0.5, l.y + leafRng() * 28);
  }

  const sparkles = [];
  let buttonVines = [];
  let buttonDripOrigins = [];
  const buttonDrips = [];
  const TARGET_BUTTON_DRIPS = 18;

  // Popup ASCII foliage frame, suspending vines & dripping particles
  const popupCanvas = document.getElementById("popup-ascii-bg");
  const pCtx = popupCanvas ? popupCanvas.getContext("2d") : null;
  let popupFrameCells = [];
  let popupVineCells = [];
  let popupFruitCells = [];
  let popupDripOrigins = [];
  const popupDrips = [];
  const TARGET_POPUP_DRIPS = 14;
  let activePopupDialog = null;

  // Layout metrics
  let viewW = 0;
  let viewH = 0;
  let dpr = 1;
  let cellW = 7;
  let cellH = 10;
  let fontSize = 11;
  let originX = 0;
  let originY = 0;
  let spriteW = 12;
  let spriteH = 16;

  // Separable box blur on tiny COLS x ROWS energy grid (canal.py shine() trick)
  function boxBlurRGB(src, dst, tmp, w, h, radius) {
    const scale = 1 / (radius * 2 + 1);
    for (let y = 0; y < h; y++) {
      let sr = 0, sg = 0, sb = 0;
      const rowOff = y * w;
      for (let j = -radius; j <= radius; j++) {
        const idx = (rowOff + clamp(j, 0, w - 1)) * 3;
        sr += src[idx];
        sg += src[idx + 1];
        sb += src[idx + 2];
      }
      for (let x = 0; x < w; x++) {
        const outIdx = (rowOff + x) * 3;
        tmp[outIdx] = sr * scale;
        tmp[outIdx + 1] = sg * scale;
        tmp[outIdx + 2] = sb * scale;

        const addIdx = (rowOff + Math.min(w - 1, x + radius + 1)) * 3;
        const subIdx = (rowOff + Math.max(0, x - radius)) * 3;
        sr += src[addIdx] - src[subIdx];
        sg += src[addIdx + 1] - src[subIdx + 1];
        sb += src[addIdx + 2] - src[subIdx + 2];
      }
    }

    for (let x = 0; x < w; x++) {
      let sr = 0, sg = 0, sb = 0;
      for (let j = -radius; j <= radius; j++) {
        const idx = (clamp(j, 0, h - 1) * w + x) * 3;
        sr += tmp[idx];
        sg += tmp[idx + 1];
        sb += tmp[idx + 2];
      }
      for (let y = 0; y < h; y++) {
        const outIdx = (y * w + x) * 3;
        dst[outIdx] = sr * scale;
        dst[outIdx + 1] = sg * scale;
        dst[outIdx + 2] = sb * scale;

        const addIdx = (Math.min(h - 1, y + radius + 1) * w + x) * 3;
        const subIdx = (Math.max(0, y - radius) * w + x) * 3;
        sr += tmp[addIdx] - tmp[subIdx];
        sg += tmp[addIdx + 1] - tmp[subIdx + 1];
        sb += tmp[addIdx + 2] - tmp[subIdx + 2];
      }
    }
  }

  function buildGlyphAtlas() {
    spriteW = Math.max(6, Math.ceil(cellW * dpr));
    spriteH = Math.max(8, Math.ceil(cellH * dpr));
    atlasCanvas.width = UNIQUE_GLYPHS.length * spriteW;
    atlasCanvas.height = TOTAL_BUCKETS * spriteH;

    const aCtx = atlasCanvas.getContext("2d");
    aCtx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);
    aCtx.textAlign = "center";
    aCtx.textBaseline = "middle";
    aCtx.font = `${(fontSize * dpr).toFixed(2)}px ${FONT_FAMILY}`;

    for (let b = 0; b < TOTAL_BUCKETS; b++) {
      aCtx.fillStyle = PALETTE_CSS[b];
      const cy = b * spriteH + spriteH * 0.5;
      for (let g = 0; g < UNIQUE_GLYPHS.length; g++) {
        const cx = g * spriteW + spriteW * 0.5;
        aCtx.fillText(UNIQUE_GLYPHS[g], cx, cy);
      }
    }
  }

  function blitGlyph(target, glyphIdx, bucket, dx, dy, alpha = 1) {
    if (alpha < 0.98) target.globalAlpha = alpha;
    target.drawImage(
      atlasCanvas,
      glyphIdx * spriteW,
      bucket * spriteH,
      spriteW,
      spriteH,
      dx,
      dy,
      cellW,
      cellH
    );
    if (alpha < 0.98) target.globalAlpha = 1;
  }

  function buildLeafGlowSprite() {
    const s = 32;
    leafGlowCanvas.width = s;
    leafGlowCanvas.height = s;
    const pCtx = leafGlowCanvas.getContext("2d");
    const g = pCtx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(210,244,186,0.52)");
    g.addColorStop(0.45, "rgba(104,174,106,0.2)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    pCtx.fillStyle = g;
    pCtx.fillRect(0, 0, s, s);
  }

  function buildBackgroundLayer() {
    bgCanvas.width = Math.max(1, Math.floor(viewW * dpr));
    bgCanvas.height = Math.max(1, Math.floor(viewH * dpr));
    const sCtx = bgCanvas.getContext("2d");
    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    sCtx.fillStyle = "#030504";
    sCtx.fillRect(0, 0, viewW, viewH);

    // Subtle soft sage/emerald ambient backlight behind the three weeping willows
    const auras = [
      { cx: 22, cy: 33, r: 28, a: 0.1 },
      { cx: 74, cy: 25, r: 52, a: 0.13 },
      { cx: 127, cy: 34, r: 27, a: 0.1 },
    ];
    for (const au of auras) {
      const x = originX + au.cx * cellW;
      const y = originY + au.cy * cellH;
      const rad = cellW * au.r;
      const g = sCtx.createRadialGradient(x, y, rad * 0.08, x, y, rad);
      g.addColorStop(0, `rgba(148, 214, 134, ${au.a})`);
      g.addColorStop(0.48, `rgba(62, 128, 76, ${(au.a * 0.45).toFixed(3)})`);
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      sCtx.fillStyle = g;
      sCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Soft continuous moss ambient glow across the full width of the ground
    const groundY = originY + GROUND_ROW * cellH;
    const bandH = cellH * 14;
    const fullGroundGrad = sCtx.createLinearGradient(0, groundY - bandH * 0.4, 0, groundY + bandH * 0.6);
    fullGroundGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    fullGroundGrad.addColorStop(0.42, "rgba(92, 156, 88, 0.055)");
    fullGroundGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    sCtx.fillStyle = fullGroundGrad;
    sCtx.fillRect(0, groundY - bandH * 0.4, viewW, bandH);

    // Soft moss light along the ground under each willow
    for (const tree of TREE_SPECS) {
      const x = originX + tree.baseX * cellW;
      const y = originY + GROUND_ROW * cellH;
      const rad = cellW * 28;
      const gg = sCtx.createRadialGradient(x, y, 2, x, y, rad);
      gg.addColorStop(0, "rgba(118, 184, 110, 0.1)");
      gg.addColorStop(1, "rgba(0, 0, 0, 0)");
      sCtx.fillStyle = gg;
      sCtx.fillRect(x - rad, y - cellH * 10, rad * 2, cellH * 20);
    }
  }

  // Bake ground + foliage/whips + trunks/limbs onto ONE rock-solid layer
  function buildStaticTreeLayer() {
    staticTreeCanvas.width = Math.max(1, Math.floor(viewW * dpr));
    staticTreeCanvas.height = Math.max(1, Math.floor(viewH * dpr));
    const tCtx = staticTreeCanvas.getContext("2d");
    tCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Extend mossy grass carpet edge-to-edge horizontally beyond 0..COLS-1 on wide screens
    const extRng = createRng(51907);
    const extFbm = createNoise(21841);
    const minCol = Math.floor(-originX / cellW) - 1;
    const maxCol = Math.ceil((viewW - originX) / cellW) + 1;
    for (let y = GROUND_ROW - 1; y < ROWS; y++) {
      const depth = (y - (GROUND_ROW - 1)) / (ROWS - (GROUND_ROW - 1));
      const rowBoost = y <= GROUND_ROW + 1 ? 1.16 : y <= GROUND_ROW + 3 ? 0.92 : 0.42;
      for (let x = minCol; x <= maxCol; x++) {
        if (x >= 0 && x < COLS) continue;
        const density =
          0.42 * (1 - depth * 0.92) * (0.72 + extFbm((x + 400) * 0.22, y * 0.55) * 0.48);
        if (extRng() > density * rowBoost) continue;
        const isFlat = extRng() < 0.58 || depth > 0.42;
        const ch = isFlat ? pickChar(GROUND_FLAT, extRng) : pickChar(GROUND_MOSS, extRng);
        const baseHeat = clamp(
          0.18 + 0.16 * (1 - depth * 0.72) + (extRng() - 0.5) * 0.16,
          0.08,
          0.62
        );
        const alpha = clamp(0.18 + (1 - depth) * 0.46 + extRng() * 0.14, 0.1, 0.72);
        blitGlyph(
          tCtx,
          GLYPH_INDEX.get(ch) ?? 0,
          leafBucket(baseHeat),
          originX + x * cellW,
          originY + y * cellH,
          alpha
        );
      }
    }

    for (let i = 0; i < groundCells.length; i++) {
      const g = groundCells[i];
      blitGlyph(tCtx, g.glyph, g.bucket, originX + g.x * cellW, originY + g.y * cellH, g.alpha);
    }
    for (let i = 0; i < foliageCells.length; i++) {
      const f = foliageCells[i];
      blitGlyph(tCtx, f.glyph, f.bucket, originX + f.x * cellW, originY + f.y * cellH, f.alpha);
    }
    for (let i = 0; i < staticWoodCells.length; i++) {
      const w = staticWoodCells[i];
      blitGlyph(tCtx, w.glyph, w.bucket, originX + w.x * cellW, originY + w.y * cellH, w.alpha);
    }
  }

  function buildGridBloom() {
    const n = COLS * ROWS;
    const energy = new Float32Array(n * 3);
    const sqEnergy = new Float32Array(n * 3);
    const near = new Float32Array(n * 3);
    const far = new Float32Array(n * 3);
    const tmp = new Float32Array(n * 3);

    const accumulate = (list, weight) => {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.isBark || c.baseHeat < 0.34) continue;
        const [r, g, b] = PALETTE_RGB[c.bucket];
        const k = (c.y * COLS + c.x) * 3;
        const w = c.alpha * weight;
        energy[k] += (r / 255) * w;
        energy[k + 1] += (g / 255) * w;
        energy[k + 2] += (b / 255) * w;
      }
    };

    accumulate(groundCells, 0.4);
    accumulate(foliageCells, 0.9);

    for (let i = 0; i < n * 3; i++) {
      const e = Math.min(1, energy[i]);
      energy[i] = e;
      sqEnergy[i] = e * e;
    }

    boxBlurRGB(energy, near, tmp, COLS, ROWS, 1);
    boxBlurRGB(sqEnergy, far, tmp, COLS, ROWS, 3);
    boxBlurRGB(far, sqEnergy, tmp, COLS, ROWS, 3);

    bloomCanvas.width = COLS;
    bloomCanvas.height = ROWS;
    const bCtx = bloomCanvas.getContext("2d");
    const img = bCtx.createImageData(COLS, ROWS);
    const data = img.data;

    for (let i = 0; i < n; i++) {
      const s = i * 3;
      const d = i * 4;
      data[d] = Math.min(255, Math.round((near[s] * 0.42 + sqEnergy[s] * 0.85) * 255));
      data[d + 1] = Math.min(255, Math.round((near[s + 1] * 0.42 + sqEnergy[s + 1] * 0.85) * 255));
      data[d + 2] = Math.min(255, Math.round((near[s + 2] * 0.42 + sqEnergy[s + 2] * 0.85) * 255));
      data[d + 3] = 255;
    }
    bCtx.putImageData(img, 0, 0);
  }

  function buildButtonVines() {
    buttonVines = [];
    buttonDripOrigins = [];
    const triggers = document.querySelectorAll(".leaf-trigger");
    if (!triggers.length || cellW <= 0 || cellH <= 0) return;

    const isMobile = viewW <= 960;
    const vRng = createRng(48271);
    const stepY = Math.max(8, cellH * 0.92);

    triggers.forEach((btn, idx) => {
      const rect = btn.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const cx = rect.left + rect.width * 0.5;
      const topY = rect.top + rect.height * 0.14;
      const bottomY = rect.bottom - rect.height * 0.16;

      // 1. Suspending vine draping from top of viewport down to the leaf
      // On mobile 2x2 grid, only draw top-to-leaf vines for the top row so they don't cross row 1 text
      const curvePhase = idx * 1.7 + 0.4;
      if (!isMobile || idx < 2) {
        const upperSteps = Math.max(1, Math.ceil(topY / stepY));
        for (let s = 0; s < upperSteps; s++) {
          const y = s * stepY;
          const t = s / Math.max(1, upperSteps - 1);
          const curve = Math.sin(t * Math.PI * 1.35 + curvePhase) * cellW * 0.85 * (1 - t * 0.6);
          const ch =
            t < 0.25
              ? pickChar(WHIP_TIP, vRng)
              : t < 0.8
              ? pickChar(WHIP_MID, vRng)
              : pickChar(WHIP_TOP, vRng);
          const heat = clamp(0.44 + t * 0.36 + (vRng() - 0.5) * 0.14, 0.3, 0.92);
          const edgeFade = clamp(y / 28, 0.2, 1);
          buttonVines.push({
            x: cx + curve,
            y,
            glyph: GLYPH_INDEX.get(ch) ?? 0,
            bucket: leafBucket(heat),
            alpha: clamp((0.52 + t * 0.34) * edgeFade, 0.18, 0.88),
            swayWeight: Math.sin(t * Math.PI) * 0.35,
            phase: curvePhase + s * 0.18,
            btnIdx: idx,
          });

          // Occasional delicate side wisp along the hanging vine
          if (s > 1 && vRng() < 0.28) {
            const side = vRng() < 0.5 ? -1 : 1;
            buttonVines.push({
              x: cx + curve + side * cellW * 0.95,
              y: y + stepY * 0.25,
              glyph: GLYPH_INDEX.get(pickChar(".,;:'v", vRng)) ?? 0,
              bucket: leafBucket(clamp(heat + 0.08, 0.4, 0.95)),
              alpha: clamp(0.45 * edgeFade, 0.15, 0.6),
              swayWeight: Math.sin(t * Math.PI) * 0.45,
              phase: curvePhase + s * 0.24,
              btnIdx: idx,
            });
          }
        }
      }

      // 2. Cascading weeping-willow tendrils hanging beneath each leaf
      const strandCount = isMobile ? 3 : 5;
      for (let k = 0; k < strandCount; k++) {
        const u = (k + 0.5) / strandCount;
        const arch = Math.sin(u * Math.PI);
        const sx = rect.left + rect.width * (0.14 + u * 0.72);
        const startY = bottomY - (1 - arch) * rect.height * 0.14;
        const strandLen = isMobile
          ? Math.round(lerp(2, 5, arch * 0.65 + vRng() * 0.35))
          : Math.round(lerp(4, 10, arch * 0.65 + vRng() * 0.35));
        const strandPhase = idx * 2.1 + k * 0.95;

        for (let step = 0; step < strandLen; step++) {
          const t = step / Math.max(1, strandLen - 1);
          const ch =
            t < 0.25
              ? pickChar(WHIP_TOP, vRng)
              : t < 0.72
              ? pickChar(WHIP_MID, vRng)
              : pickChar(WHIP_TIP, vRng);
          const heat = clamp(0.68 - t * 0.24 + (vRng() - 0.5) * 0.14, 0.34, 0.94);
          const alpha = clamp(0.84 - t * 0.52 + (vRng() - 0.5) * 0.08, 0.2, 0.9);
          buttonVines.push({
            x: sx,
            y: startY + step * stepY,
            glyph: GLYPH_INDEX.get(ch) ?? 0,
            bucket: leafBucket(heat),
            alpha,
            swayWeight: 0.18 + t * 0.85,
            phase: strandPhase + step * 0.15,
            btnIdx: idx,
          });
        }

        // Drip origin near the lower half / tip of each tendril
        buttonDripOrigins.push({
          x: sx,
          y: startY + (strandLen - 1) * stepY * 0.75,
          btnIdx: idx,
          bucket: leafBucket(clamp(0.76 + (vRng() - 0.5) * 0.18, 0.6, 0.98)),
        });
      }
    });
  }

  function spawnButtonDrip(btnIdx = null) {
    if (!buttonDripOrigins.length) return;
    let pool = buttonDripOrigins;
    if (btnIdx !== null) {
      const filtered = buttonDripOrigins.filter((o) => o.btnIdx === btnIdx);
      if (filtered.length) pool = filtered;
    }
    const src = pool[Math.floor(leafRng() * pool.length)];
    buttonDrips.push({
      x: src.x + (leafRng() - 0.5) * cellW * 1.6,
      y: src.y + (leafRng() - 0.5) * cellH * 0.8,
      vx: (leafRng() - 0.35) * cellW * 0.85,
      vy: cellH * (1.35 + leafRng() * 1.65),
      swayAmp: cellW * (0.9 + leafRng() * 1.9),
      swayFreq: 0.7 + leafRng() * 1.1,
      phase: leafRng() * Math.PI * 2,
      glyph: FALL_GLYPHS[Math.floor(leafRng() * FALL_GLYPHS.length)],
      bucket: src.bucket,
      alpha: 0.72 + leafRng() * 0.26,
      life: 0,
      maxLife: 7.5 + leafRng() * 7.5,
      flickerSpeed: 1.6 + leafRng() * 2.2,
    });
  }

  function buildPopupAsciiFrame(dialog) {
    popupFrameCells = [];
    popupVineCells = [];
    popupFruitCells = [];
    popupDripOrigins = [];
    popupDrips.length = 0;
    if (!popupCanvas || !pCtx || !dialog || cellW <= 0 || cellH <= 0) return;

    popupCanvas.width = Math.max(1, Math.floor(viewW * dpr));
    popupCanvas.height = Math.max(1, Math.floor(viewH * dpr));

    const rect = dialog.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    const isMobile = viewW <= 960;
    const pRng = createRng(82913);
    const stepX = Math.max(6, cellW * 0.95);
    const stepY = Math.max(8, cellH * 0.92);

    // 1. Suspending ASCII vines draping from top of viewport down to the popup's top edge
    const upperVineCount = isMobile ? 3 : rect.width > 700 ? 6 : 4;
    for (let v = 0; v < upperVineCount; v++) {
      const u = (v + 0.5) / upperVineCount;
      const vx = rect.left + rect.width * (0.08 + u * 0.84);
      const targetY = rect.top + 8;
      const steps = Math.max(1, Math.ceil(targetY / stepY));
      const curvePhase = v * 1.45 + 0.6;

      for (let s = 0; s < steps; s++) {
        const y = s * stepY;
        const t = s / Math.max(1, steps - 1);
        const curve = Math.sin(t * Math.PI * 1.4 + curvePhase) * cellW * 0.9 * (1 - t * 0.5);
        const ch =
          t < 0.25
            ? pickChar(WHIP_TIP, pRng)
            : t < 0.8
            ? pickChar(WHIP_MID, pRng)
            : pickChar(WHIP_TOP, pRng);
        const heat = clamp(0.46 + t * 0.38 + (pRng() - 0.5) * 0.14, 0.34, 0.94);
        const edgeFade = clamp(y / 28, 0.2, 1);
        popupVineCells.push({
          x: vx + curve,
          y,
          glyph: GLYPH_INDEX.get(ch) ?? 0,
          bucket: leafBucket(heat),
          alpha: clamp((0.54 + t * 0.34) * edgeFade, 0.18, 0.9),
          swayWeight: Math.sin(t * Math.PI) * 0.32,
          phase: curvePhase + s * 0.16,
        });

        if (s > 1 && pRng() < 0.26) {
          const side = pRng() < 0.5 ? -1 : 1;
          popupVineCells.push({
            x: vx + curve + side * cellW * 0.95,
            y: y + stepY * 0.25,
            glyph: GLYPH_INDEX.get(pickChar(".,;:'v", pRng)) ?? 0,
            bucket: leafBucket(clamp(heat + 0.08, 0.44, 0.96)),
            alpha: clamp(0.48 * edgeFade, 0.16, 0.62),
            swayWeight: Math.sin(t * Math.PI) * 0.42,
            phase: curvePhase + s * 0.22,
          });
        }
      }
    }

    // 2. Thicker carved ASCII willow-wood plank border & bark grain hugging the popup
    const ringCount = isMobile ? 3 : 5;
    const padX = cellW * (isMobile ? 2.2 : 4.1);
    const padY = cellH * (isMobile ? 1.9 : 3.4);
    const left = rect.left - padX;
    const right = rect.right + padX;
    const top = rect.top - padY;
    const bottom = rect.bottom + padY;

    const addWoodGlyph = (x, y, ch, heat, alpha) => {
      popupFrameCells.push({
        x,
        y,
        glyph: GLYPH_INDEX.get(ch) ?? 0,
        bucket: barkBucket(clamp(heat, 0.08, 0.98)),
        alpha: clamp(alpha, 0.22, 0.96),
        shimmer: false,
        phase: 0,
        isBark: true,
      });
    };

    // Horizontal top & bottom timber planks (5-ring weathered willow wood grain)
    for (let x = left; x <= right; x += stepX) {
      const edgeU = Math.min(x - left, right - x) / Math.max(1, (right - left) * 0.16);
      const isCorner = edgeU < 0.45;
      for (let ring = 0; ring < ringCount; ring++) {
        const distNorm = ring / (ringCount - 1);
        if (ring === ringCount - 1 && pRng() < 0.34) continue;
        const topCh = isCorner
          ? pickChar("X/\\|=r", pRng)
          : ring <= 1
          ? pickChar("=-~_=", pRng)
          : pickChar("-~_=r:x", pRng);
        const botCh = isCorner
          ? pickChar("X/\\|_r", pRng)
          : ring <= 1
          ? pickChar("=_~-=", pRng)
          : pickChar("-~_=:rx", pRng);
        // Moonlit upper bark ridge, deeper umber underside
        const topHeat = 0.82 - distNorm * 0.36 + (pRng() - 0.5) * 0.16;
        const botHeat = 0.48 - distNorm * 0.24 + (pRng() - 0.5) * 0.14;
        const alpha = 0.95 - distNorm * 0.3;
        addWoodGlyph(x, rect.top - ring * stepY * 0.78, topCh, topHeat, alpha);
        addWoodGlyph(x, rect.bottom + ring * stepY * 0.78, botCh, botHeat, alpha);
      }
    }

    // Vertical left & right carved timber posts (5-ring furrowed willow bark)
    for (let y = top; y <= bottom; y += stepY) {
      const edgeV = Math.min(y - top, bottom - y) / Math.max(1, (bottom - top) * 0.16);
      const isCorner = edgeV < 0.45;
      for (let ring = 0; ring < ringCount; ring++) {
        const distNorm = ring / (ringCount - 1);
        if (ring === ringCount - 1 && pRng() < 0.32) continue;
        const sideCh = isCorner
          ? pickChar("|X/\\:r", pRng)
          : ring <= 1
          ? pickChar("|||:x", pRng)
          : pickChar("|r:x/\\", pRng);
        // Lit left ridge matching tree's warmEdge lighting, darker shaded right edge
        const leftHeat = 0.76 - distNorm * 0.32 + (pRng() - 0.5) * 0.16;
        const rightHeat = 0.5 - distNorm * 0.26 + (pRng() - 0.5) * 0.14;
        const alpha = 0.94 - distNorm * 0.3;
        addWoodGlyph(rect.left - ring * stepX * 0.88, y, sideCh, leftHeat, alpha);
        addWoodGlyph(rect.right + ring * stepX * 0.88, y, sideCh, rightHeat, alpha);
      }
    }

    // Subtle mossy willow leaf tufts clinging to the top corners of the thicker wood plank
    const cornerSpots = [
      { cx: rect.left - stepX * 0.6, cy: rect.top - stepY * 1.4 },
      { cx: rect.right + stepX * 0.6, cy: rect.top - stepY * 1.4 },
    ];
    for (const spot of cornerSpots) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const d = Math.hypot(dx / 4.2, dy / 2.2);
          if (d > 1 || pRng() > 0.72 * (1 - d * 0.6)) continue;
          const ch = d < 0.45 ? pickChar(LEAF_MID, pRng) : pickChar(LEAF_SPARSE, pRng);
          popupFrameCells.push({
            x: spot.cx + dx * stepX * 0.85,
            y: spot.cy + dy * stepY * 0.8,
            glyph: GLYPH_INDEX.get(ch) ?? 0,
            bucket: leafBucket(clamp(0.55 + (1 - d) * 0.34 + (pRng() - 0.5) * 0.15, 0.35, 0.95)),
            alpha: clamp(0.84 - d * 0.42, 0.24, 0.88),
            shimmer: pRng() < 0.2,
            phase: pRng() * Math.PI * 2,
            isBark: false,
          });
        }
      }
    }

    // Willow tree fruit / catkin seed-capsule clusters nestled along the thicker wooden sign border
    const fruitClusters = [
      { cx: rect.left + rect.width * 0.14, cy: rect.top - stepY * 1.35, dir: 1 },
      { cx: rect.left + rect.width * 0.72, cy: rect.top - stepY * 1.45, dir: 1 },
      { cx: rect.right + stepX * 2.2, cy: rect.top + rect.height * 0.34, dir: 1 },
      { cx: rect.left - stepX * 2.2, cy: rect.bottom - rect.height * 0.28, dir: 1 },
      { cx: rect.left + rect.width * 0.28, cy: rect.bottom + stepY * 2.1, dir: 1 },
      { cx: rect.left + rect.width * 0.84, cy: rect.bottom + stepY * 2.0, dir: 1 },
    ];
    const fruitGlyphs = ["o", "*", "8", "°", "·"];
    for (let f = 0; f < fruitClusters.length; f++) {
      const fc = fruitClusters[f];
      const phaseBase = f * 1.3 + 0.5;
      // Tiny stem + 3-4 dangling willow catkin / capsule beads
      popupFruitCells.push({
        x: fc.cx,
        y: fc.cy - stepY * 0.45,
        ch: "'",
        color: "rgb(142, 186, 118)",
        alpha: 0.78,
        phase: phaseBase,
        swayWeight: 0.15,
      });
      const podCount = 3 + (f % 2);
      for (let p = 0; p < podCount; p++) {
        const offsetX = (p % 2 === 0 ? -0.35 : 0.35) * cellW + (pRng() - 0.5) * cellW * 0.3;
        const offsetY = p * stepY * 0.68 * fc.dir;
        const isTip = p === podCount - 1;
        popupFruitCells.push({
          x: fc.cx + offsetX,
          y: fc.cy + offsetY,
          ch: isTip ? pickChar("*·°", pRng) : fruitGlyphs[Math.floor(pRng() * 3)],
          color: p === 0 ? "rgb(218, 198, 122)" : isTip ? "rgb(248, 240, 194)" : "rgb(236, 222, 152)",
          alpha: clamp(0.92 - p * 0.08, 0.65, 0.96),
          phase: phaseBase + p * 0.35,
          swayWeight: 0.25 + p * 0.22,
        });
      }
    }

    // 3. Cascading weeping-willow tendrils draping below the popup
    const lowerStrands = rect.width > 700 ? 11 : 7;
    for (let k = 0; k < lowerStrands; k++) {
      const u = (k + 0.5) / lowerStrands;
      const edgeFactor = Math.abs(u - 0.5) * 2;
      const sx = rect.left + rect.width * (0.04 + u * 0.92);
      const startY = rect.bottom + stepY * 0.5;
      const strandLen = Math.round(lerp(5, 13, (0.35 + edgeFactor * 0.45) * (0.65 + pRng() * 0.35)));
      const strandPhase = k * 0.9 + 1.1;

      for (let step = 0; step < strandLen; step++) {
        const t = step / Math.max(1, strandLen - 1);
        const ch =
          t < 0.25
            ? pickChar(WHIP_TOP, pRng)
            : t < 0.72
            ? pickChar(WHIP_MID, pRng)
            : pickChar(WHIP_TIP, pRng);
        const heat = clamp(0.72 - t * 0.26 + (pRng() - 0.5) * 0.14, 0.36, 0.96);
        const alpha = clamp(0.86 - t * 0.54 + (pRng() - 0.5) * 0.08, 0.2, 0.92);
        popupVineCells.push({
          x: sx,
          y: startY + step * stepY,
          glyph: GLYPH_INDEX.get(ch) ?? 0,
          bucket: leafBucket(heat),
          alpha,
          swayWeight: 0.2 + t * 0.9,
          phase: strandPhase + step * 0.14,
        });
      }

      popupDripOrigins.push({
        x: sx,
        y: startY + (strandLen - 1) * stepY * 0.75,
        bucket: leafBucket(clamp(0.78 + (pRng() - 0.5) * 0.16, 0.62, 0.98)),
      });
    }

    for (let i = 0; i < TARGET_POPUP_DRIPS; i++) {
      spawnPopupDrip();
      const d = popupDrips[popupDrips.length - 1];
      if (d) d.y += leafRng() * Math.max(40, viewH * 0.18);
    }
  }

  function spawnPopupDrip() {
    if (!popupDripOrigins.length) return;
    const src = popupDripOrigins[Math.floor(leafRng() * popupDripOrigins.length)];
    popupDrips.push({
      x: src.x + (leafRng() - 0.5) * cellW * 1.4,
      y: src.y + (leafRng() - 0.5) * cellH * 0.6,
      vx: (leafRng() - 0.35) * cellW * 0.8,
      vy: cellH * (1.25 + leafRng() * 1.5),
      swayAmp: cellW * (0.8 + leafRng() * 1.6),
      swayFreq: 0.7 + leafRng() * 1.1,
      phase: leafRng() * Math.PI * 2,
      glyph: FALL_GLYPHS[Math.floor(leafRng() * FALL_GLYPHS.length)],
      bucket: src.bucket,
      alpha: 0.74 + leafRng() * 0.24,
      life: 0,
      maxLife: 5.5 + leafRng() * 5.5,
      flickerSpeed: 1.6 + leafRng() * 2.2,
    });
  }

  function renderPopupFrame(time) {
    if (!popupCanvas || !pCtx) return;
    pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pCtx.clearRect(0, 0, viewW, viewH);
    if (!activePopupDialog || !popupBackdrop || popupBackdrop.hidden) return;

    const highlightBucket = LEAF_BUCKETS - 1;

    // 1. Additive sage aura glow along the mossy corner tufts & hanging vines (bark stays earthy)
    pCtx.save();
    pCtx.globalCompositeOperation = "lighter";
    for (let i = 0; i < popupFrameCells.length; i += 2) {
      const c = popupFrameCells[i];
      if (c.isBark) continue;
      pCtx.globalAlpha = c.alpha * 0.32;
      pCtx.drawImage(
        leafGlowCanvas,
        c.x - cellW * 1.2,
        c.y - cellH * 0.8,
        cellW * 3.4,
        cellH * 2.6
      );
    }
    for (let i = 0; i < popupVineCells.length; i += 2) {
      const v = popupVineCells[i];
      const sway =
        (Math.sin(time * 1.05 + v.phase) * cellW * 0.42 + pointer.gust * cellW * 0.75) *
        v.swayWeight;
      pCtx.globalAlpha = v.alpha * 0.32;
      pCtx.drawImage(
        leafGlowCanvas,
        v.x + sway - cellW * 1.1,
        v.y - cellH * 0.7,
        cellW * 3.2,
        cellH * 2.4
      );
    }
    pCtx.restore();

    // 2. Woven ASCII foliage border
    for (let i = 0; i < popupFrameCells.length; i++) {
      const c = popupFrameCells[i];
      blitGlyph(pCtx, c.glyph, c.bucket, c.x, c.y, c.alpha);
      if (c.shimmer) {
        const wave = Math.sin(time * 1.25 + c.phase);
        if (wave > 0.74) {
          blitGlyph(pCtx, c.glyph, highlightBucket, c.x, c.y, ((wave - 0.74) / 0.26) * 0.52);
        }
      }
    }

    // 3. Swaying suspending vines & cascading tendrils
    for (let i = 0; i < popupVineCells.length; i++) {
      const v = popupVineCells[i];
      const sway =
        (Math.sin(time * 1.05 + v.phase) * cellW * 0.42 + pointer.gust * cellW * 0.75) *
        v.swayWeight;
      const vx = v.x + sway;
      blitGlyph(pCtx, v.glyph, v.bucket, vx, v.y, v.alpha);
      const shimmerWave = Math.sin(time * 1.35 + v.phase * 1.7);
      if (shimmerWave > 0.78) {
        blitGlyph(pCtx, v.glyph, highlightBucket, vx, v.y, ((shimmerWave - 0.78) / 0.22) * 0.5);
      }
    }

    // 3b. Willow tree fruit / golden catkin clusters along the sign border
    if (popupFruitCells.length) {
      pCtx.save();
      pCtx.textAlign = "center";
      pCtx.textBaseline = "middle";
      pCtx.font = `${fontSize.toFixed(2)}px ${FONT_FAMILY}`;
      for (let i = 0; i < popupFruitCells.length; i++) {
        const fc = popupFruitCells[i];
        const sway =
          (Math.sin(time * 1.15 + fc.phase) * cellW * 0.38 + pointer.gust * cellW * 0.65) *
          fc.swayWeight;
        const fx = fc.x + sway;
        const pulse = 0.84 + 0.16 * Math.sin(time * 1.5 + fc.phase);
        pCtx.globalAlpha = fc.alpha * pulse * 0.36;
        pCtx.drawImage(
          leafGlowCanvas,
          fx - cellW * 1.1,
          fc.y - cellH * 0.75,
          cellW * 2.2,
          cellH * 1.8
        );
        pCtx.globalAlpha = fc.alpha * pulse;
        pCtx.fillStyle = fc.color;
        pCtx.fillText(fc.ch, fx, fc.y);
      }
      pCtx.restore();
    }

    // 4. Glowing dripping particles falling off the popup's tendrils
    for (let i = 0; i < popupDrips.length; i++) {
      const d = popupDrips[i];
      const lifeRatio = d.life / d.maxLife;
      const fadeIn = clamp(d.life * 2.2, 0, 1);
      const fadeOut =
        clamp((viewH - d.y) / (cellH * 4), 0, 1) *
        clamp(1 - (lifeRatio - 0.78) / 0.22, 0, 1);
      const flicker = 0.82 + 0.18 * Math.sin(time * d.flickerSpeed + d.phase);
      const alpha = d.alpha * fadeIn * fadeOut * flicker;
      if (alpha <= 0.03) continue;

      pCtx.globalAlpha = alpha * 0.44;
      pCtx.drawImage(
        leafGlowCanvas,
        d.x - cellW * 0.85,
        d.y - cellH * 0.55,
        cellW * 2.7,
        cellH * 2.1
      );
      blitGlyph(pCtx, d.glyph, d.bucket, d.x, d.y, alpha);
    }
    pCtx.globalAlpha = 1;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    viewW = window.innerWidth;
    viewH = window.innerHeight;

    canvas.width = Math.max(1, Math.floor(viewW * dpr));
    canvas.height = Math.max(1, Math.floor(viewH * dpr));

    const isMobile = viewW <= 960;
    const intro = document.querySelector(".intro");
    const leafCanopy = document.querySelector(".leaf-canopy");
    const headerHeight = intro ? intro.getBoundingClientRect().height : 96;
    const canopyBottom = leafCanopy ? leafCanopy.getBoundingClientRect().bottom : headerHeight + 72;
    const topMargin = isMobile
      ? Math.max(headerHeight + 24, canopyBottom - 8)
      : headerHeight + Math.max(12, viewH * 0.025);
    const bottomMargin = Math.max(10, viewH * 0.02);
    const sideMargin = Math.max(10, viewW * 0.025);

    // On narrow portrait phones, frame closely on the lush center weeping willow instead of shrinking all 3 tiny
    const availW = isMobile
      ? Math.max(260, viewW * (viewW < 540 ? 1.65 : 1.25))
      : Math.max(260, viewW - sideMargin * 2);
    const availH = Math.max(240, viewH - topMargin - bottomMargin);

    const maxCellW = availW / COLS;
    const maxCellH = availH / ROWS;
    const targetRatio = 1.42;

    if (maxCellH / maxCellW > targetRatio) {
      cellW = maxCellW;
      cellH = cellW * targetRatio;
    } else {
      cellH = maxCellH;
      cellW = cellH / targetRatio;
    }

    fontSize = cellH * 1.12;
    originX = (viewW - COLS * cellW) * 0.5;
    originY = topMargin + (availH - ROWS * cellH) * 0.72;

    buildLeafGlowSprite();
    buildGlyphAtlas();
    buildBackgroundLayer();
    buildStaticTreeLayer();
    buildGridBloom();
    buildButtonVines();
    if (activePopupDialog && popupBackdrop && !popupBackdrop.hidden) {
      buildPopupAsciiFrame(activePopupDialog);
    }
    if (!buttonDrips.length && buttonDripOrigins.length) {
      for (let i = 0; i < TARGET_BUTTON_DRIPS; i++) {
        spawnButtonDrip();
        const d = buttonDrips[buttonDrips.length - 1];
        d.y += leafRng() * Math.max(80, viewH * 0.35);
      }
    }
  }

  // Gentle pointer breeze affects only drifting willow leaves (trees stay calm & grounded)
  const pointer = {
    gust: 0,
    targetGust: 0,
  };

  window.addEventListener(
    "pointermove",
    (e) => {
      if (reducedMotion) return;
      const nx = e.clientX / Math.max(1, viewW);
      pointer.targetGust = clamp((nx - 0.5) * 1.4, -0.8, 0.8);
    },
    { passive: true }
  );

  window.addEventListener(
    "pointerleave",
    () => {
      pointer.targetGust = 0;
    },
    { passive: true }
  );

  canvas.addEventListener("click", (e) => {
    if (reducedMotion || !canopySpawnCells.length) return;
    const gridX = (e.clientX - originX) / cellW;
    const gridY = (e.clientY - originY) / cellH;
    const burstCount = 10;
    for (let i = 0; i < burstCount; i++) {
      let src = null;
      if (gridX > 0 && gridX < COLS && gridY > 0 && gridY < GROUND_ROW) {
        const candidates = canopySpawnCells.filter(
          (c) => Math.hypot(c.x - gridX, c.y - gridY) < 18
        );
        if (candidates.length > 0) {
          src = candidates[Math.floor(leafRng() * candidates.length)];
        }
      }
      spawnLeaf(src);
      const leaf = fallingLeaves[fallingLeaves.length - 1];
      leaf.vx += (leafRng() - 0.5) * 2.8;
      leaf.vy *= 0.82 + leafRng() * 0.5;
    }
  });

  function updateParticles(dt, time) {
    pointer.gust += (pointer.targetGust - pointer.gust) * Math.min(1, dt * 2.8);
    const wind = Math.sin(time * 0.42) * 0.55 + pointer.gust * 2.4;

    for (let i = fallingLeaves.length - 1; i >= 0; i--) {
      const l = fallingLeaves[i];
      l.life += dt;
      const flutter = Math.sin(time * l.swayFreq + l.phase) * l.swayAmp;
      l.x += (l.vx + flutter + wind) * dt;
      l.y += (l.vy + Math.cos(time * l.swayFreq * 1.4 + l.phase) * 0.4) * dt;

      if (l.y >= GROUND_ROW + 0.2 || l.life >= l.maxLife || l.x < -5 || l.x > COLS + 5) {
        if (l.y >= GROUND_ROW - 0.3 && l.x > 4 && l.x < COLS - 4) {
          sparkles.push({
            x: l.x,
            y: GROUND_ROW + (leafRng() - 0.2) * 1.6,
            glyph: l.glyph,
            life: 0,
            maxLife: 1.4 + leafRng() * 1.3,
          });
        }
        fallingLeaves.splice(i, 1);
      }
    }

    while (fallingLeaves.length < TARGET_FALLING) {
      spawnLeaf();
    }

    const groundPxY = originY + GROUND_ROW * cellH;
    for (let i = buttonDrips.length - 1; i >= 0; i--) {
      const d = buttonDrips[i];
      d.life += dt;
      const flutter = Math.sin(time * d.swayFreq + d.phase) * d.swayAmp;
      d.x += (d.vx + flutter + wind * cellW * 0.8) * dt;
      d.y += (d.vy + Math.cos(time * d.swayFreq * 1.3 + d.phase) * cellH * 0.35) * dt;

      if (d.y >= groundPxY + cellH * 0.2 || d.life >= d.maxLife || d.x < -30 || d.x > viewW + 30) {
        if (d.y >= groundPxY - cellH * 0.4) {
          const gx = (d.x - originX) / cellW;
          if (gx > 4 && gx < COLS - 4) {
            sparkles.push({
              x: gx,
              y: GROUND_ROW + (leafRng() - 0.2) * 1.6,
              glyph: d.glyph,
              life: 0,
              maxLife: 1.4 + leafRng() * 1.3,
            });
          }
        }
        buttonDrips.splice(i, 1);
      }
    }

    while (buttonDrips.length < TARGET_BUTTON_DRIPS && buttonDripOrigins.length) {
      spawnButtonDrip();
    }

    if (activePopupDialog && popupBackdrop && !popupBackdrop.hidden) {
      for (let i = popupDrips.length - 1; i >= 0; i--) {
        const d = popupDrips[i];
        d.life += dt;
        const flutter = Math.sin(time * d.swayFreq + d.phase) * d.swayAmp;
        d.x += (d.vx + flutter + wind * cellW * 0.75) * dt;
        d.y += (d.vy + Math.cos(time * d.swayFreq * 1.3 + d.phase) * cellH * 0.3) * dt;
        if (d.y >= viewH + 20 || d.life >= d.maxLife || d.x < -30 || d.x > viewW + 30) {
          popupDrips.splice(i, 1);
        }
      }
      while (popupDrips.length < TARGET_POPUP_DRIPS && popupDripOrigins.length) {
        spawnPopupDrip();
      }
    }

    for (let i = sparkles.length - 1; i >= 0; i--) {
      sparkles[i].life += dt;
      if (sparkles[i].life >= sparkles[i].maxLife) {
        sparkles.splice(i, 1);
      }
    }
  }

  function renderFrame(time) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Deep dark nocturnal background + soft sage glow
    ctx.drawImage(bgCanvas, 0, 0, viewW, viewH);

    // 2. Soft static two-scale willow bloom
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.54;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bloomCanvas, originX, originY, COLS * cellW, ROWS * cellH);
    ctx.restore();

    // 3. Rock-solid weeping willows and mossy ground
    ctx.drawImage(staticTreeCanvas, 0, 0, viewW, viewH);

    // 4. Subtle moonlit shimmer on scattered willow leaves
    const highlightBucket = LEAF_BUCKETS - 1;
    for (let i = 0; i < shimmerCells.length; i++) {
      const c = shimmerCells[i];
      const wave = Math.sin(time * c.shimmerSpeed + c.phase);
      if (wave < 0.72) continue;
      const alpha = ((wave - 0.72) / 0.28) * 0.48;
      blitGlyph(
        ctx,
        c.glyph,
        highlightBucket,
        originX + c.x * cellW,
        originY + c.y * cellH,
        alpha
      );
    }


    // 5. Suspending ASCII vines & hanging willow tendrils with soft shining glow
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < buttonVines.length; i++) {
      const v = buttonVines[i];
      const sway =
        (Math.sin(time * 1.05 + v.phase) * cellW * 0.42 + pointer.gust * cellW * 0.75) *
        v.swayWeight;
      const vx = v.x + sway;
      if (i % 2 === 0) {
        ctx.globalAlpha = v.alpha * 0.34;
        ctx.drawImage(
          leafGlowCanvas,
          vx - cellW * 1.1,
          v.y - cellH * 0.7,
          cellW * 3.2,
          cellH * 2.4
        );
      }
    }
    ctx.restore();

    for (let i = 0; i < buttonVines.length; i++) {
      const v = buttonVines[i];
      const sway =
        (Math.sin(time * 1.05 + v.phase) * cellW * 0.42 + pointer.gust * cellW * 0.75) *
        v.swayWeight;
      const vx = v.x + sway;
      blitGlyph(ctx, v.glyph, v.bucket, vx, v.y, v.alpha);
      const shimmerWave = Math.sin(time * 1.35 + v.phase * 1.7);
      if (shimmerWave > 0.76) {
        const sAlpha = ((shimmerWave - 0.76) / 0.24) * 0.52;
        blitGlyph(ctx, v.glyph, highlightBucket, vx, v.y, sAlpha);
      }
    }

    // 6. Drifting willow leaves & button dripping particles
    for (let i = 0; i < fallingLeaves.length; i++) {
      const l = fallingLeaves[i];
      const lifeRatio = l.life / l.maxLife;
      const fadeIn = clamp(l.life * 1.8, 0, 1);
      const fadeOut =
        clamp((GROUND_ROW + 1.2 - l.y) / 3.2, 0, 1) *
        clamp(1 - (lifeRatio - 0.82) / 0.18, 0, 1);
      const flicker = 0.82 + 0.18 * Math.sin(time * l.flickerSpeed + l.phase);
      const alpha = l.alpha * fadeIn * fadeOut * flicker;
      if (alpha <= 0.03) continue;

      const px = originX + l.x * cellW;
      const py = originY + l.y * cellH;
      ctx.globalAlpha = alpha * 0.4;
      ctx.drawImage(
        leafGlowCanvas,
        px - cellW * 0.85,
        py - cellH * 0.55,
        cellW * 2.7,
        cellH * 2.1
      );
      blitGlyph(ctx, l.glyph, l.bucket, px, py, alpha);
    }

    const groundPxY = originY + GROUND_ROW * cellH;
    for (let i = 0; i < buttonDrips.length; i++) {
      const d = buttonDrips[i];
      const lifeRatio = d.life / d.maxLife;
      const fadeIn = clamp(d.life * 2.2, 0, 1);
      const fadeOut =
        clamp((groundPxY + cellH * 1.2 - d.y) / (cellH * 3.5), 0, 1) *
        clamp(1 - (lifeRatio - 0.8) / 0.2, 0, 1);
      const flicker = 0.82 + 0.18 * Math.sin(time * d.flickerSpeed + d.phase);
      const alpha = d.alpha * fadeIn * fadeOut * flicker;
      if (alpha <= 0.03) continue;

      ctx.globalAlpha = alpha * 0.44;
      ctx.drawImage(
        leafGlowCanvas,
        d.x - cellW * 0.85,
        d.y - cellH * 0.55,
        cellW * 2.7,
        cellH * 2.1
      );
      blitGlyph(ctx, d.glyph, d.bucket, d.x, d.y, alpha);
    }
    ctx.globalAlpha = 1;

    // 7. Soft landing leaf glints on the mossy bank
    for (let i = 0; i < sparkles.length; i++) {
      const s = sparkles[i];
      const alpha = Math.sin((s.life / s.maxLife) * Math.PI) * 0.68;
      if (alpha <= 0.02) continue;
      blitGlyph(
        ctx,
        s.glyph,
        LEAF_BUCKETS - 2,
        originX + s.x * cellW,
        originY + s.y * cellH,
        alpha
      );
    }

    renderPopupFrame(time);
  }

  let rafId = null;
  let lastRenderTs = 0;
  let elapsed = 0;

  function loop(ts) {
    if (!lastRenderTs) lastRenderTs = ts;
    const sinceLast = ts - lastRenderTs;

    if (sinceLast >= FRAME_INTERVAL_MS) {
      const dt = Math.min(0.08, sinceLast / 1000);
      lastRenderTs = ts - (sinceLast % FRAME_INTERVAL_MS);

      if (!document.hidden) {
        elapsed += dt;
        updateParticles(dt, elapsed);
        renderFrame(elapsed);
      }
    }
    rafId = requestAnimationFrame(loop);
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      renderFrame(elapsed);
    }, 120);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) lastRenderTs = 0;
  });

  const copyEmailButtons = document.querySelectorAll(".copy-email");
  copyEmailButtons.forEach((copyEmailButton) => {
    copyEmailButton.addEventListener("click", async () => {
      const email = copyEmailButton.dataset.email;
      const originalText = copyEmailButton.textContent;
      try {
        await navigator.clipboard.writeText(email);
      } catch {
        const input = document.createElement("textarea");
        input.value = email;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        input.remove();
      }

      copyEmailButton.textContent = "copied";
      window.setTimeout(() => {
        copyEmailButton.textContent = originalText;
      }, 1200);
    });
  });

  const leafTriggers = document.querySelectorAll(".leaf-trigger");
  const popupBackdrop = document.getElementById("popup-backdrop");
  const popupDialogs = document.querySelectorAll(".popup-dialog");
  const popupCloseButtons = document.querySelectorAll(".popup-close");
  let activeTrigger = null;
  let closeTimer = null;

  function closePopup() {
    if (!popupBackdrop || popupBackdrop.hidden) return;
    popupBackdrop.classList.remove("is-open");
    leafTriggers.forEach((btn) => {
      btn.classList.remove("is-active");
      btn.setAttribute("aria-expanded", "false");
    });
    const triggerToFocus = activeTrigger;
    activeTrigger = null;
    activePopupDialog = null;
    clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      popupBackdrop.hidden = true;
      popupDialogs.forEach((d) => {
        d.hidden = true;
      });
      if (pCtx && popupCanvas) {
        pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        pCtx.clearRect(0, 0, viewW, viewH);
      }
      if (triggerToFocus) triggerToFocus.focus();
    }, 180);
  }

  function openPopup(name, trigger) {
    if (!popupBackdrop) return;
    const target = document.getElementById(`popup-${name}`);
    if (!target) return;

    if (activeTrigger === trigger && !popupBackdrop.hidden) {
      closePopup();
      return;
    }

    clearTimeout(closeTimer);
    popupDialogs.forEach((d) => {
      d.hidden = d !== target;
    });
    leafTriggers.forEach((btn) => {
      const isCurrent = btn === trigger;
      btn.classList.toggle("is-active", isCurrent);
      btn.setAttribute("aria-expanded", String(isCurrent));
    });

    activeTrigger = trigger;
    activePopupDialog = target;
    popupBackdrop.hidden = false;
    requestAnimationFrame(() => {
      popupBackdrop.classList.add("is-open");
      buildPopupAsciiFrame(target);
      renderPopupFrame(elapsed);
      const closeBtn = target.querySelector(".popup-close");
      if (closeBtn) closeBtn.focus();
    });
  }

  leafTriggers.forEach((trigger, idx) => {
    trigger.addEventListener("mouseenter", () => {
      if (reducedMotion || !buttonDripOrigins.length) return;
      for (let i = 0; i < 3; i++) spawnButtonDrip(idx);
    });
    trigger.addEventListener("click", () => {
      if (!reducedMotion && buttonDripOrigins.length) {
        for (let i = 0; i < 5; i++) spawnButtonDrip(idx);
      }
      openPopup(trigger.dataset.popup, trigger);
    });
  });

  popupCloseButtons.forEach((btn) => {
    btn.addEventListener("click", closePopup);
  });

  if (popupBackdrop) {
    popupBackdrop.addEventListener("click", (e) => {
      if (e.target === popupBackdrop || e.target.classList.contains("popup-stage")) {
        closePopup();
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closePopup();
  });

  resize();
  renderFrame(0);
  if (!reducedMotion) {
    rafId = requestAnimationFrame(loop);
  }
})();
