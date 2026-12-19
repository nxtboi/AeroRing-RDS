import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export interface ProceduralTextureSet {
  turfMap: THREE.CanvasTexture;
  turfBump: THREE.CanvasTexture;
  turfRoughness: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
  metalBump: THREE.CanvasTexture;
  propBlurAlpha: THREE.CanvasTexture;
  batteryLabelMap: THREE.CanvasTexture;
  netAlpha: THREE.CanvasTexture;
  ballMap: THREE.CanvasTexture;
  ballBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  goalFasciaMap: THREE.CanvasTexture;
  goalLedMap: THREE.CanvasTexture;
  goalFieldAlpha: THREE.CanvasTexture;
  wallPanelMap: THREE.CanvasTexture;
  wallPanelBump: THREE.CanvasTexture;
  floodlightMap: THREE.CanvasTexture;
  windsockMap: THREE.CanvasTexture;
  glareHalo: THREE.CanvasTexture;
  bannerBlueMap: THREE.CanvasTexture;
  bannerAmberMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. High-resolution championship arena turf (1024x1536 mapped to 20m x 33m pitch)
  const [turfC, tCtx] = makeCanvas(1024, 1536);
  const stripeCount = 12;
  const stripeH = turfC.height / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    tCtx.fillStyle = i % 2 === 0 ? '#184b2c' : '#1f5b36';
    tCtx.fillRect(0, i * stripeH, turfC.width, stripeH + 1);
    // Subtle cross-mow gradient across each band for photorealistic directional nap
    const nap = tCtx.createLinearGradient(0, i * stripeH, 0, (i + 1) * stripeH);
    nap.addColorStop(0, 'rgba(255,255,255,0.035)');
    nap.addColorStop(0.5, 'rgba(0,0,0,0.0)');
    nap.addColorStop(1, 'rgba(0,0,0,0.055)');
    tCtx.fillStyle = nap;
    tCtx.fillRect(0, i * stripeH, turfC.width, stripeH);
  }
  // Micro-blade turf texture + subtle crumb rubber infill granules
  for (let i = 0; i < 68000; i++) {
    const x = Math.random() * turfC.width;
    const y = Math.random() * turfC.height;
    const r = Math.random();
    if (r < 0.42) {
      tCtx.fillStyle = 'rgba(110, 186, 112, 0.14)';
      tCtx.fillRect(x, y, 1.5, 4);
    } else if (r < 0.85) {
      tCtx.fillStyle = 'rgba(8, 28, 16, 0.22)';
      tCtx.fillRect(x, y, 2, 3);
    } else {
      tCtx.fillStyle = 'rgba(16, 20, 22, 0.28)'; // tiny crumb rubber infill speck
      tCtx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle turf wear patches directly under the goal-line takeoff spots
  for (const gy of [Math.round(turfC.height * 0.09375), Math.round(turfC.height * 0.90625)]) {
    const wear = tCtx.createRadialGradient(turfC.width / 2, gy, 18, turfC.width / 2, gy, 180);
    wear.addColorStop(0, 'rgba(18, 28, 20, 0.22)');
    wear.addColorStop(1, 'rgba(18, 28, 20, 0)');
    tCtx.fillStyle = wear;
    tCtx.fillRect(turfC.width / 2 - 200, gy - 180, 400, 360);
  }

  // Crisp outer perimeter border + technical zone accents
  tCtx.fillStyle = 'rgba(14, 165, 233, 0.14)'; // Blue defensive zone tint (top/Z-)
  tCtx.fillRect(0, 0, turfC.width, 190);
  tCtx.fillStyle = 'rgba(245, 158, 11, 0.14)'; // Amber defensive zone tint (bottom/Z+)
  tCtx.fillRect(0, turfC.height - 190, turfC.width, 190);

  // Field lines
  tCtx.strokeStyle = 'rgba(244, 248, 252, 0.92)';
  tCtx.lineWidth = 10;
  tCtx.strokeRect(48, 48, turfC.width - 96, turfC.height - 96);

  // Halfway line
  tCtx.beginPath();
  tCtx.moveTo(48, turfC.height / 2);
  tCtx.lineTo(turfC.width - 48, turfC.height / 2);
  tCtx.stroke();

  // Center circle & inner target ring
  tCtx.beginPath();
  tCtx.arc(turfC.width / 2, turfC.height / 2, 160, 0, Math.PI * 2);
  tCtx.stroke();
  tCtx.strokeStyle = 'rgba(244, 248, 252, 0.45)';
  tCtx.lineWidth = 5;
  tCtx.beginPath();
  tCtx.arc(turfC.width / 2, turfC.height / 2, 62, 0, Math.PI * 2);
  tCtx.stroke();
  tCtx.fillStyle = '#f8fafc';
  tCtx.beginPath();
  tCtx.arc(turfC.width / 2, turfC.height / 2, 12, 0, Math.PI * 2);
  tCtx.fill();

  // Penalty / Goal projection arcs
  tCtx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  tCtx.lineWidth = 8;
  tCtx.strokeRect(turfC.width / 2 - 220, 48, 440, 210);
  tCtx.beginPath();
  tCtx.arc(turfC.width / 2, 258, 120, 0, Math.PI);
  tCtx.stroke();

  tCtx.strokeStyle = 'rgba(253, 211, 77, 0.85)';
  tCtx.strokeRect(turfC.width / 2 - 220, turfC.height - 258, 440, 210);
  tCtx.beginPath();
  tCtx.arc(turfC.width / 2, turfC.height - 258, 120, Math.PI, Math.PI * 2);
  tCtx.stroke();

  // Official FIDA 5-dot starting lines positioned 1.5m from each short side wall (1.5 / 16 = 9.375%)
  const startOffsetY = Math.round(turfC.height * (1.5 / 16));
  const drawStartDots = (yy: number, color: string) => {
    tCtx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
    tCtx.lineWidth = 3;
    tCtx.setLineDash([12, 12]);
    tCtx.beginPath();
    tCtx.moveTo(140, yy);
    tCtx.lineTo(turfC.width - 140, yy);
    tCtx.stroke();
    tCtx.setLineDash([]);
    for (let i = -2; i <= 2; i++) {
      tCtx.fillStyle = color;
      tCtx.beginPath();
      tCtx.arc(turfC.width / 2 + i * 140, yy, 14, 0, Math.PI * 2);
      tCtx.fill();
      tCtx.strokeStyle = '#f8fafc';
      tCtx.lineWidth = 4;
      tCtx.stroke();
    }
  };
  drawStartDots(startOffsetY, '#0ea5e9');
  drawStartDots(turfC.height - startOffsetY, '#f97316');

  // Subtle yardage ticks
  tCtx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 1; i < 6; i++) {
    const yy = (turfC.height / 6) * i;
    tCtx.fillRect(48, yy - 2, 34, 4);
    tCtx.fillRect(turfC.width - 82, yy - 2, 34, 4);
  }

  const turfMap = new THREE.CanvasTexture(turfC);
  turfMap.colorSpace = THREE.SRGBColorSpace;
  turfMap.anisotropy = maxAnisotropy;

  // Turf bump + roughness maps (linear)
  const [tbC, tbCtx] = makeCanvas(256, 256);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 90 + Math.floor(Math.random() * 110);
    tbCtx.fillStyle = `rgb(${v},${v},${v})`;
    tbCtx.fillRect(x, y, 2, 2);
  }
  const turfBump = new THREE.CanvasTexture(tbC);
  turfBump.wrapS = turfBump.wrapT = THREE.RepeatWrapping;
  turfBump.repeat.set(10, 16);
  turfBump.anisotropy = maxAnisotropy;

  const turfRoughness = new THREE.CanvasTexture(tbC);
  turfRoughness.wrapS = turfRoughness.wrapT = THREE.RepeatWrapping;
  turfRoughness.repeat.set(10, 16);

  // 2. Aerospace Fine 3K Glossy Carbon-Fiber Twill (color + bump + roughness)
  const [cfC, cfCtx] = makeCanvas(256, 256);
  const [cfbC, cfbCtx] = makeCanvas(256, 256);
  const [cfrC, cfrCtx] = makeCanvas(256, 256);
  cfCtx.fillStyle = '#11151b';
  cfCtx.fillRect(0, 0, 256, 256);
  cfbCtx.fillStyle = '#707070';
  cfbCtx.fillRect(0, 0, 256, 256);
  cfrCtx.fillStyle = '#555555';
  cfrCtx.fillRect(0, 0, 256, 256);

  const cell = 8; // Tight 2x2 diagonal twill weave (4x finer than before!)
  for (let y = 0; y < 256; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      const ix = x / cell;
      const iy = y / cell;
      const isWarp = (ix + iy) % 4 < 2;
      const g = isWarp
        ? cfCtx.createLinearGradient(x, y, x + cell, y)
        : cfCtx.createLinearGradient(x, y, x, y + cell);
      g.addColorStop(0, '#0d1117');
      g.addColorStop(0.32, isWarp ? '#37414f' : '#1f2630');
      g.addColorStop(0.55, isWarp ? '#4c5767' : '#2a3340');
      g.addColorStop(1, '#0b0e13');
      cfCtx.fillStyle = g;
      cfCtx.fillRect(x, y, cell, cell);

      cfbCtx.fillStyle = isWarp ? '#c6c6c6' : '#585858';
      cfbCtx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);

      cfrCtx.fillStyle = isWarp ? '#343434' : '#7a7a7a';
      cfrCtx.fillRect(x, y, cell, cell);
    }
  }
  const carbonMap = new THREE.CanvasTexture(cfC);
  carbonMap.colorSpace = THREE.SRGBColorSpace;
  carbonMap.wrapS = carbonMap.wrapT = THREE.RepeatWrapping;
  carbonMap.repeat.set(6, 6);
  carbonMap.anisotropy = maxAnisotropy;

  const carbonBump = new THREE.CanvasTexture(cfbC);
  carbonBump.wrapS = carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(6, 6);

  const carbonRoughness = new THREE.CanvasTexture(cfrC);
  carbonRoughness.wrapS = carbonRoughness.wrapT = THREE.RepeatWrapping;
  carbonRoughness.repeat.set(6, 6);

  // 2b. Machined Brushed Titanium / Anodized Aluminum Micro-Grain Bump
  const [mbC, mbCtx] = makeCanvas(128, 128);
  mbCtx.fillStyle = '#808080';
  mbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y++) {
    const shade = 108 + Math.floor(Math.sin(y * 1.7) * 14 + (Math.random() - 0.5) * 30);
    mbCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    mbCtx.fillRect(0, y, 128, 1);
  }
  const metalBump = new THREE.CanvasTexture(mbC);
  metalBump.wrapS = metalBump.wrapT = THREE.RepeatWrapping;
  metalBump.repeat.set(2, 2);

  // 2c. Propeller Radial Motion-Blur Streak Alpha Disc
  const [pbC, pbCtx] = makeCanvas(256, 256);
  pbCtx.clearRect(0, 0, 256, 256);
  const prGrad = pbCtx.createRadialGradient(128, 128, 18, 128, 128, 124);
  prGrad.addColorStop(0.0, 'rgba(0,0,0,0.0)');
  prGrad.addColorStop(0.18, 'rgba(255,255,255,0.22)');
  prGrad.addColorStop(0.65, 'rgba(255,255,255,0.52)');
  prGrad.addColorStop(0.92, 'rgba(255,255,255,0.88)');
  prGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  pbCtx.fillStyle = prGrad;
  pbCtx.beginPath();
  pbCtx.arc(128, 128, 124, 0, Math.PI * 2);
  pbCtx.fill();
  // Add subtle swept blade arcs so spinning props look ultra-realistic
  pbCtx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 3; i++) {
    const startA = (i / 3) * Math.PI * 2;
    const sweepGrad = pbCtx.createLinearGradient(
      128 + Math.cos(startA) * 110,
      128 + Math.sin(startA) * 110,
      128 + Math.cos(startA + 0.9) * 110,
      128 + Math.sin(startA + 0.9) * 110,
    );
    sweepGrad.addColorStop(0, 'rgba(255,255,255,0.0)');
    sweepGrad.addColorStop(0.5, 'rgba(255,255,255,0.65)');
    sweepGrad.addColorStop(1, 'rgba(255,255,255,0.0)');
    pbCtx.strokeStyle = sweepGrad;
    pbCtx.lineWidth = 44;
    pbCtx.beginPath();
    pbCtx.arc(128, 128, 72, startA, startA + 1.05);
    pbCtx.stroke();
  }
  pbCtx.globalCompositeOperation = 'source-over';
  const propBlurAlpha = new THREE.CanvasTexture(pbC);
  propBlurAlpha.colorSpace = THREE.SRGBColorSpace;

  // 2d. High-Contrast LiPo Race Battery Shrink-Wrap Texture
  const [batC, batCtx] = makeCanvas(256, 128);
  batCtx.fillStyle = '#0f172a';
  batCtx.fillRect(0, 0, 256, 128);
  // Subtle carbon strip border
  batCtx.fillStyle = '#1e293b';
  batCtx.fillRect(0, 0, 256, 18);
  batCtx.fillRect(0, 110, 256, 18);
  // Accent racing stripe
  batCtx.fillStyle = '#0ea5e9';
  batCtx.fillRect(0, 18, 256, 10);
  batCtx.fillStyle = '#f59e0b';
  batCtx.fillRect(190, 18, 66, 10);
  // Bold pack specs
  batCtx.fillStyle = '#f8fafc';
  batCtx.font = 'bold 28px monospace';
  batCtx.fillText('6S · 1300', 18, 66);
  batCtx.fillStyle = '#38bdf8';
  batCtx.font = 'bold 16px sans-serif';
  batCtx.fillText('120C RACE HV LiPo', 18, 92);
  batCtx.fillStyle = '#fbbf24';
  batCtx.fillRect(202, 46, 36, 44);
  batCtx.fillStyle = '#0f172a';
  batCtx.font = 'bold 11px sans-serif';
  batCtx.fillText('HV', 211, 72);
  const batteryLabelMap = new THREE.CanvasTexture(batC);
  batteryLabelMap.colorSpace = THREE.SRGBColorSpace;
  batteryLabelMap.anisotropy = maxAnisotropy;

  // 3. Arena Safety Net Alpha Mesh (subtle diamond grid)
  const [netC, nCtx] = makeCanvas(128, 128);
  nCtx.clearRect(0, 0, 128, 128);
  nCtx.strokeStyle = 'rgba(220, 232, 245, 0.55)';
  nCtx.lineWidth = 3;
  nCtx.beginPath();
  nCtx.moveTo(0, 0); nCtx.lineTo(128, 128);
  nCtx.moveTo(128, 0); nCtx.lineTo(0, 128);
  nCtx.moveTo(0, 64); nCtx.lineTo(64, 0);
  nCtx.moveTo(64, 128); nCtx.lineTo(128, 64);
  nCtx.moveTo(0, 64); nCtx.lineTo(64, 128);
  nCtx.moveTo(64, 0); nCtx.lineTo(128, 64);
  nCtx.stroke();
  const netAlpha = new THREE.CanvasTexture(netC);
  netAlpha.colorSpace = THREE.SRGBColorSpace;
  netAlpha.wrapS = netAlpha.wrapT = THREE.RepeatWrapping;
  netAlpha.repeat.set(22, 8);
  netAlpha.anisotropy = maxAnisotropy;

  // 4. High-visibility Aero Soccer Ball Panel Map
  const [ballC, bCtx] = makeCanvas(512, 256);
  const [ballBC, bbCtx] = makeCanvas(512, 256);
  bCtx.fillStyle = '#f1f5f9';
  bCtx.fillRect(0, 0, 512, 256);
  bbCtx.fillStyle = '#c8c8c8';
  bbCtx.fillRect(0, 0, 512, 256);

  // Modern geometric aero panels (pentagon-inspired bands)
  bCtx.strokeStyle = '#0f172a';
  bCtx.lineWidth = 6;
  bbCtx.strokeStyle = '#202020';
  bbCtx.lineWidth = 8;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 8; col++) {
      const cx = col * 64 + (row % 2 ? 32 : 0);
      const cy = row * 64 + 32;
      const isDark = (row + col) % 3 === 0;
      bCtx.beginPath();
      bbCtx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const px = cx + Math.cos(ang) * 28;
        const py = cy + Math.sin(ang) * 26;
        if (k === 0) {
          bCtx.moveTo(px, py);
          bbCtx.moveTo(px, py);
        } else {
          bCtx.lineTo(px, py);
          bbCtx.lineTo(px, py);
        }
      }
      bCtx.closePath();
      bbCtx.closePath();
      if (isDark) {
        bCtx.fillStyle = '#141c28';
        bCtx.fill();
      } else if ((row + col) % 3 === 1) {
        bCtx.fillStyle = '#e2e8f0';
        bCtx.fill();
      }
      bCtx.stroke();
      bbCtx.stroke();
    }
  }
  // High-contrast equatorial speed band so spin reads clearly at 4K
  bCtx.fillStyle = '#0ea5e9';
  bCtx.fillRect(0, 120, 512, 16);
  bCtx.fillStyle = '#f59e0b';
  bCtx.fillRect(0, 114, 512, 5);
  bCtx.fillRect(0, 137, 512, 5);

  const ballMap = new THREE.CanvasTexture(ballC);
  ballMap.colorSpace = THREE.SRGBColorSpace;
  ballMap.anisotropy = maxAnisotropy;
  const ballBump = new THREE.CanvasTexture(ballBC);

  // 5. Soft Radial Contact Shadow Disc
  const [shC, sCtx] = makeCanvas(128, 128);
  const grad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shC);

  // 6. Architectural Stadium Concrete / Apron
  const [conC, cCtx] = makeCanvas(256, 256);
  cCtx.fillStyle = '#252b34';
  cCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 30 + Math.floor(Math.random() * 24);
    cCtx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    cCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  cCtx.strokeStyle = 'rgba(0,0,0,0.22)';
  cCtx.lineWidth = 2;
  cCtx.strokeRect(0, 0, 128, 128);
  cCtx.strokeRect(128, 128, 128, 128);
  const concreteMap = new THREE.CanvasTexture(conC);
  concreteMap.colorSpace = THREE.SRGBColorSpace;
  concreteMap.wrapS = concreteMap.wrapT = THREE.RepeatWrapping;
  concreteMap.repeat.set(16, 16);
  concreteMap.anisotropy = maxAnisotropy;

  // 7. Official FIDA Goal Ring Front/Back Fascia Plate (1024x1024 planar ring UV)
  // Exact official FIDA 60cm inner : 100cm outer proportion (rInner/rOuter = 0.600 -> 307px..512px)
  const [gfC, gfCtx] = makeCanvas(1024, 1024);
  const cx = 512;
  const cy = 512;
  gfCtx.fillStyle = '#e6edf5';
  gfCtx.fillRect(0, 0, 1024, 1024);

  // Radial brushed satin off-white competition shell + dark recessed LED bezel channels
  const ringGrad = gfCtx.createRadialGradient(cx, cy, 307, cx, cy, 512);
  ringGrad.addColorStop(0.0, '#101620'); // Inner edge
  ringGrad.addColorStop(0.07, '#1a2230'); // Protective inner rubber bumper lip
  ringGrad.addColorStop(0.11, '#e8eef6'); // Satin white inner shoulder
  ringGrad.addColorStop(0.19, '#f1f5f9'); // Clean white inner band
  ringGrad.addColorStop(0.22, '#18202c'); // Dark recessed white-LED diffuser bezel
  ringGrad.addColorStop(0.32, '#18202c');
  ringGrad.addColorStop(0.35, '#e2e8f0'); // Satin white separator band
  ringGrad.addColorStop(0.40, '#161d28'); // Dark recessed main team-LED channel bezel
  ringGrad.addColorStop(0.60, '#161d28');
  ringGrad.addColorStop(0.63, '#e8eef6'); // Bold satin off-white outer competition drum face
  ringGrad.addColorStop(0.91, '#cbd5e1'); // Subtle bevel shading toward outer edge
  ringGrad.addColorStop(0.94, '#1b2432'); // Dark outer bumper flange
  ringGrad.addColorStop(1.0, '#0f141c');
  gfCtx.fillStyle = ringGrad;
  gfCtx.fillRect(0, 0, 1024, 1024);

  // Subtle concentric machined brush lines on outer satin white shell
  for (let r = 438; r < 496; r += 3) {
    gfCtx.strokeStyle = r % 6 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.06)';
    gfCtx.lineWidth = 1;
    gfCtx.beginPath();
    gfCtx.arc(cx, cy, r, 0, Math.PI * 2);
    gfCtx.stroke();
  }

  // Segmented molded shell panel seams (12 radial joints around the ring)
  gfCtx.save();
  gfCtx.translate(cx, cy);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    gfCtx.save();
    gfCtx.rotate(a);
    gfCtx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
    gfCtx.lineWidth = 2.5;
    gfCtx.beginPath();
    gfCtx.moveTo(436, 0);
    gfCtx.lineTo(498, 0);
    gfCtx.stroke();

    // Precision dark anodized alignment ticks at cardinal & 30-deg marks
    if (i % 3 === 0) {
      gfCtx.fillStyle = '#0f172a';
      gfCtx.fillRect(452, -7, 18, 14);
    } else {
      gfCtx.fillStyle = 'rgba(30, 41, 59, 0.58)';
      gfCtx.fillRect(456, -2.5, 11, 5);
    }
    gfCtx.restore();
  }
  gfCtx.restore();

  // Official curved stencil markings along top & bottom satin white outer arcs
  const drawArcText = (text: string, radius: number, centerAngle: number, flip: boolean, fontPx: number) => {
    gfCtx.save();
    gfCtx.translate(cx, cy);
    gfCtx.font = `800 ${fontPx}px "Inter", "Segoe UI", sans-serif`;
    gfCtx.fillStyle = '#0f172a';
    gfCtx.textAlign = 'center';
    gfCtx.textBaseline = 'middle';
    const step = flip ? -0.056 : 0.056;
    const total = (text.length - 1) * Math.abs(step);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const ang = centerAngle + (flip ? -total / 2 + i * Math.abs(step) : total / 2 - i * Math.abs(step));
      gfCtx.save();
      gfCtx.rotate(ang);
      gfCtx.translate(radius, 0);
      gfCtx.rotate(flip ? Math.PI / 2 : -Math.PI / 2);
      gfCtx.fillText(ch, 0, 0);
      gfCtx.restore();
    }
    gfCtx.restore();
  };
  drawArcText('FIDA · OFFICIAL GOAL', 468, -Math.PI / 2, true, 22);
  drawArcText('60CM INNER · 100CM OUTER', 468, Math.PI / 2, false, 18);

  const goalFasciaMap = new THREE.CanvasTexture(gfC);
  goalFasciaMap.colorSpace = THREE.SRGBColorSpace;
  goalFasciaMap.anisotropy = maxAnisotropy;

  // 8. Frosted Diffused LED Strip Texture (subtle discrete hotspots + lens seams)
  const [glC, glCtx] = makeCanvas(1024, 64);
  glCtx.fillStyle = '#d4dde8';
  glCtx.fillRect(0, 0, 1024, 64);
  const segCount = 32;
  const segW = 1024 / segCount;
  for (let i = 0; i < segCount; i++) {
    const sx = i * segW;
    const lg = glCtx.createRadialGradient(sx + segW * 0.5, 32, 2, sx + segW * 0.5, 32, segW * 0.62);
    lg.addColorStop(0.0, '#ffffff');
    lg.addColorStop(0.55, '#e8eef5');
    lg.addColorStop(1.0, '#b2bfd0');
    glCtx.fillStyle = lg;
    glCtx.fillRect(sx, 0, segW, 64);
    // Hairline molded polycarbonate diffuser seam every 4 LEDs
    if (i % 4 === 0) {
      glCtx.fillStyle = 'rgba(20, 28, 38, 0.72)';
      glCtx.fillRect(sx - 1.5, 0, 3, 64);
    } else {
      glCtx.fillStyle = 'rgba(30, 41, 59, 0.16)';
      glCtx.fillRect(sx - 0.5, 0, 1, 64);
    }
  }
  const goalLedMap = new THREE.CanvasTexture(glC);
  goalLedMap.colorSpace = THREE.SRGBColorSpace;
  goalLedMap.wrapS = goalLedMap.wrapT = THREE.RepeatWrapping;
  goalLedMap.repeat.set(2, 1);
  goalLedMap.anisotropy = maxAnisotropy;

  // 9. Subtle Radial Scoring Plane Alpha (open see-through center, soft edge ring glow)
  const [gfaC, gfaCtx] = makeCanvas(256, 256);
  gfaCtx.fillStyle = '#000000';
  gfaCtx.fillRect(0, 0, 256, 256);
  const faGrad = gfaCtx.createRadialGradient(128, 128, 12, 128, 128, 126);
  faGrad.addColorStop(0.0, 'rgba(255,255,255,0.06)');
  faGrad.addColorStop(0.72, 'rgba(255,255,255,0.16)');
  faGrad.addColorStop(0.95, 'rgba(255,255,255,0.88)');
  faGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  gfaCtx.fillStyle = faGrad;
  gfaCtx.beginPath();
  gfaCtx.arc(128, 128, 126, 0, Math.PI * 2);
  gfaCtx.fill();
  // Subtle optical IR beam lines at 12/3/6/9 o'clock
  gfaCtx.strokeStyle = 'rgba(255,255,255,0.28)';
  gfaCtx.lineWidth = 2;
  gfaCtx.beginPath();
  gfaCtx.moveTo(128, 6); gfaCtx.lineTo(128, 250);
  gfaCtx.moveTo(6, 128); gfaCtx.lineTo(250, 128);
  gfaCtx.stroke();
  const goalFieldAlpha = new THREE.CanvasTexture(gfaC);

  // 10. Architectural Ribbed Acoustic Cladding Panels (color + bump for end-zone walls)
  const [wpC, wpCtx] = makeCanvas(512, 512);
  const [wpbC, wpbCtx] = makeCanvas(512, 512);
  wpCtx.fillStyle = '#1b222c';
  wpCtx.fillRect(0, 0, 512, 512);
  wpbCtx.fillStyle = '#707070';
  wpbCtx.fillRect(0, 0, 512, 512);
  // Vertical corrugated architectural ribs
  for (let x = 0; x < 512; x += 16) {
    const g = wpCtx.createLinearGradient(x, 0, x + 16, 0);
    g.addColorStop(0.0, '#121820');
    g.addColorStop(0.2, '#283240');
    g.addColorStop(0.5, '#1f2834');
    g.addColorStop(0.85, '#151c24');
    g.addColorStop(1.0, '#0f141b');
    wpCtx.fillStyle = g;
    wpCtx.fillRect(x, 0, 16, 512);

    const gb = wpbCtx.createLinearGradient(x, 0, x + 16, 0);
    gb.addColorStop(0.0, '#2a2a2a');
    gb.addColorStop(0.25, '#dedede');
    gb.addColorStop(0.75, '#7c7c7c');
    gb.addColorStop(1.0, '#242424');
    wpbCtx.fillStyle = gb;
    wpbCtx.fillRect(x, 0, 16, 512);
  }
  // Horizontal modular panel seams + subtle bolts
  for (let y = 0; y < 512; y += 128) {
    wpCtx.fillStyle = 'rgba(8, 12, 18, 0.72)';
    wpCtx.fillRect(0, y, 512, 4);
    wpCtx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    wpCtx.fillRect(0, y + 4, 512, 2);
    wpbCtx.fillStyle = '#181818';
    wpbCtx.fillRect(0, y, 512, 4);
  }
  // Subtle micro-weathering noise
  for (let i = 0; i < 6500; i++) {
    const rx = Math.random() * 512;
    const ry = Math.random() * 512;
    wpCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
    wpCtx.fillRect(rx, ry, 2, 2);
  }
  const wallPanelMap = new THREE.CanvasTexture(wpC);
  wallPanelMap.colorSpace = THREE.SRGBColorSpace;
  wallPanelMap.wrapS = wallPanelMap.wrapT = THREE.RepeatWrapping;
  wallPanelMap.repeat.set(6, 2);
  wallPanelMap.anisotropy = maxAnisotropy;
  const wallPanelBump = new THREE.CanvasTexture(wpbC);
  wallPanelBump.wrapS = wallPanelBump.wrapT = THREE.RepeatWrapping;
  wallPanelBump.repeat.set(6, 2);

  // 11. Multi-Emitter Stadium Floodlight Array Texture (realistic projector banks)
  const [flC, flCtx] = makeCanvas(512, 192);
  flCtx.fillStyle = '#141a22';
  flCtx.fillRect(0, 0, 512, 192);
  const cols = 8;
  const rows = 3;
  const cellW = 512 / cols;
  const cellH = 192 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx2 = c * cellW + cellW * 0.5;
      const cy2 = r * cellH + cellH * 0.5;
      const lg = flCtx.createRadialGradient(cx2, cy2, 2, cx2, cy2, cellW * 0.44);
      lg.addColorStop(0.0, '#ffffff');
      lg.addColorStop(0.55, '#fff6e0');
      lg.addColorStop(0.85, '#94a3b8');
      lg.addColorStop(1.0, '#1e293b');
      flCtx.fillStyle = lg;
      flCtx.fillRect(c * cellW + 5, r * cellH + 5, cellW - 10, cellH - 10);
    }
  }
  const floodlightMap = new THREE.CanvasTexture(flC);
  floodlightMap.colorSpace = THREE.SRGBColorSpace;
  floodlightMap.anisotropy = maxAnisotropy;

  // 12. Soft Radial Glare Halo Sprite Texture
  const [ghC, ghCtx] = makeCanvas(256, 256);
  const ghGrad = ghCtx.createRadialGradient(128, 128, 4, 128, 128, 126);
  ghGrad.addColorStop(0.0, 'rgba(255, 248, 224, 0.92)');
  ghGrad.addColorStop(0.18, 'rgba(255, 238, 196, 0.42)');
  ghGrad.addColorStop(0.52, 'rgba(210, 228, 255, 0.12)');
  ghGrad.addColorStop(1.0, 'rgba(210, 228, 255, 0.0)');
  ghCtx.fillStyle = ghGrad;
  ghCtx.fillRect(0, 0, 256, 256);
  const glareHalo = new THREE.CanvasTexture(ghC);
  glareHalo.colorSpace = THREE.SRGBColorSpace;

  // 13. Authentic Striped Aviation Windsock Fabric Texture
  const [wsC, wsCtx] = makeCanvas(256, 256);
  for (let i = 0; i < 5; i++) {
    wsCtx.fillStyle = i % 2 === 0 ? '#ea580c' : '#f1f5f9';
    wsCtx.fillRect(0, i * (256 / 5), 256, 256 / 5 + 1);
  }
  // Fabric ripstop stitching grain
  for (let y = 0; y < 256; y += 8) {
    wsCtx.fillStyle = 'rgba(0,0,0,0.06)';
    wsCtx.fillRect(0, y, 256, 1);
  }
  const windsockMap = new THREE.CanvasTexture(wsC);
  windsockMap.colorSpace = THREE.SRGBColorSpace;
  windsockMap.anisotropy = maxAnisotropy;

  // 14. Championship End-Zone LED Ribbon Banner Textures
  const buildBannerTex = (accent: string, label: string, bg: string) => {
    const [bnc, bnCtx] = makeCanvas(1024, 96);
    bnCtx.fillStyle = bg;
    bnCtx.fillRect(0, 0, 1024, 96);
    // Top & bottom light bars
    bnCtx.fillStyle = accent;
    bnCtx.fillRect(0, 0, 1024, 8);
    bnCtx.fillRect(0, 88, 1024, 8);
    // Subtle angled racing hash marks
    bnCtx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = -40; x < 1080; x += 64) {
      bnCtx.beginPath();
      bnCtx.moveTo(x, 96);
      bnCtx.lineTo(x + 28, 96);
      bnCtx.lineTo(x + 56, 0);
      bnCtx.lineTo(x + 28, 0);
      bnCtx.closePath();
      bnCtx.fill();
    }
    bnCtx.font = '800 38px "Inter", "Segoe UI", sans-serif';
    bnCtx.fillStyle = '#f8fafc';
    bnCtx.textAlign = 'center';
    bnCtx.textBaseline = 'middle';
    bnCtx.fillText(label, 256, 48);
    bnCtx.fillText(label, 768, 48);
    bnCtx.fillStyle = accent;
    bnCtx.fillRect(508, 20, 8, 56);
    const tex = new THREE.CanvasTexture(bnc);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };
  const bannerBlueMap = buildBannerTex('#38bdf8', 'FIDA · CLASS 40 ARENA', '#09192b');
  const bannerAmberMap = buildBannerTex('#f59e0b', 'FIDA · WORLD SERIES', '#1f1407');

  return {
    turfMap,
    turfBump,
    turfRoughness,
    carbonMap,
    carbonBump,
    carbonRoughness,
    metalBump,
    propBlurAlpha,
    batteryLabelMap,
    netAlpha,
    ballMap,
    ballBump,
    contactShadow,
    concreteMap,
    goalFasciaMap,
    goalLedMap,
    goalFieldAlpha,
    wallPanelMap,
    wallPanelBump,
    floodlightMap,
    windsockMap,
    glareHalo,
    bannerBlueMap,
    bannerAmberMap,
    dispose: () => {
      turfMap.dispose();
      turfBump.dispose();
      turfRoughness.dispose();
      carbonMap.dispose();
      carbonBump.dispose();
      carbonRoughness.dispose();
      metalBump.dispose();
      propBlurAlpha.dispose();
      batteryLabelMap.dispose();
      netAlpha.dispose();
      ballMap.dispose();
      ballBump.dispose();
      contactShadow.dispose();
      concreteMap.dispose();
      goalFasciaMap.dispose();
      goalLedMap.dispose();
      goalFieldAlpha.dispose();
      wallPanelMap.dispose();
      wallPanelBump.dispose();
      floodlightMap.dispose();
      windsockMap.dispose();
      glareHalo.dispose();
      bannerBlueMap.dispose();
      bannerAmberMap.dispose();
    },
  };
}
