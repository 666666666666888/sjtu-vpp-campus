// 上海交大閔行校區「100% 原創俯視遊戲底圖 (1376x768) ＋ 冬季雪地飄雪特效 ＋ 九色分區專屬聚光燈高亮 ＋ 60FPS 電流校巴」引擎

window.SJTUGameMap = (function () {
  const LOGICAL_W = 1376;
  const LOGICAL_H = 768;

  let canvas = null;
  let ctx = null;
  let baseImgEl = null;
  let callbacks = { onHoverZone: null, onSelectZone: null };

  let sim = null;
  let targetHour = 19;
  let displayHour = 19;
  let season = 'winter';
  let policies = {};
  let hoveredZoneId = null;
  let selectedZoneId = 'ALL';
  let dimmedZones = new Set();

  const zoneAnim = {};

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // 9 大關鍵建築分區：每個區域擁有獨立鮮明的專屬高亮主題色（懸停與選中均按該區專屬色發光！）
  const ZONES_REGIONS = [
    {
      id: 'east_teach',
      label: '東部教學樓區',
      color: '#3b82f6', // 寶石亮藍
      badgePos: { x: 808, y: 586 },
      polygons: [
        [[744, 434], [872, 434], [872, 748], [744, 748]]
      ]
    },
    {
      id: 'library',
      label: '三大圖書館·文博',
      color: '#06b6d4', // 冰川電光青
      badgePos: { x: 780, y: 325 },
      polygons: [
        [[692, 268], [868, 268], [868, 380], [692, 380]],
        [[172, 434], [318, 434], [318, 520], [172, 520]],
        [[1268, 444], [1360, 444], [1360, 560], [1268, 560]]
      ]
    },
    {
      id: 'west_teach',
      label: '上中下院·行政群',
      color: '#818cf8', // 星辰靛紫藍
      badgePos: { x: 393, y: 498 },
      polygons: [
        [[332, 434], [454, 434], [454, 564], [332, 564]],
        [[172, 672], [318, 672], [318, 756], [172, 756]],
        [[1074, 274], [1202, 274], [1202, 372], [1074, 372]]
      ]
    },
    {
      id: 'east_dorm',
      label: '東一～東四區宿舍',
      color: '#facc15', // 流光亮金
      badgePos: { x: 614, y: 152 },
      polygons: [
        [[546, 14], [652, 14], [652, 148], [686, 148], [686, 264], [546, 264]],
        [[546, 434], [720, 434], [720, 504], [632, 504], [632, 598], [546, 598]]
      ]
    },
    {
      id: 'west_dorm',
      label: '西區宿舍·子衿街',
      color: '#f97316', // 活力亮橙
      badgePos: { x: 260, y: 324 },
      polygons: [
        [[254, 14], [456, 14], [456, 148], [344, 148], [344, 256], [254, 256]],
        [[166, 264], [348, 264], [348, 384], [166, 384]]
      ]
    },
    {
      id: 'canteen',
      label: '一～七餐·九大食堂',
      color: '#f43f5e', // 熾熱玫瑰紅
      badgePos: { x: 678, y: 552 },
      polygons: [
        [[636, 508], [720, 508], [720, 596], [636, 596]],
        [[352, 264], [456, 264], [456, 384], [352, 384]],
        [[970, 434], [1014, 434], [1014, 548], [970, 548]],
        [[1268, 272], [1360, 272], [1360, 364], [1268, 364]]
      ]
    },
    {
      id: 'sports',
      label: '致遠泳館·體育場館',
      color: '#2dd4bf', // 薄荷松石綠
      badgePos: { x: 86, y: 506 },
      polygons: [
        [[12, 436], [158, 436], [158, 756], [12, 756]],
        [[12, 12], [246, 12], [246, 254], [12, 254]],
        [[348, 152], [456, 152], [456, 256], [348, 256]],
        [[340, 570], [456, 570], [456, 756], [340, 756]],
        [[656, 14], [868, 14], [868, 148], [656, 148]],
        [[546, 602], [720, 602], [720, 754], [546, 754]]
      ]
    },
    {
      id: 'ecology',
      label: '思源/致遠湖·植物園',
      color: '#22c55e', // 翡翠鮮綠
      badgePos: { x: 1140, y: 546 },
      polygons: [
        [[690, 150], [870, 150], [870, 264], [690, 264]],
        [[546, 268], [686, 268], [686, 380], [546, 380]],
        [[176, 524], [334, 524], [334, 668], [176, 668]],
        [[1016, 434], [1264, 434], [1264, 756], [1016, 756]]
      ]
    },
    {
      id: 'medical_lab',
      label: '🔒校醫院·科研紅線',
      color: '#c084fc', // 霓虹亮紫
      badgePos: { x: 1165, y: 206 },
      polygons: [
        [[12, 262], [158, 262], [158, 430], [12, 430]],
        [[968, 14], [1362, 14], [1362, 266], [968, 266]],
        [[968, 554], [1096, 554], [1096, 706], [968, 706]],
        [[1184, 562], [1360, 562], [1360, 712], [1184, 712]]
      ]
    }
  ];

  // 冬季校園雪地積雪覆霜熱區（草坪、林蔭、湖岸、大屋頂覆上一層柔和白雪霜感）
  const SNOW_BANKS = [
    { x: 1140, y: 530, rx: 78, ry: 74, a: 0.34 }, // 致遠湖中央大草坪雪地
    { x: 625, y: 680, rx: 72, ry: 60, a: 0.30 },  // 棒球場草坪積雪
    { x: 128, y: 125, rx: 85, ry: 80, a: 0.28 },  // 霍體圓頂與周邊草地積雪
    { x: 402, y: 202, rx: 46, ry: 40, a: 0.35 },  // 氣膜館白頂積雪
    { x: 780, y: 205, rx: 85, ry: 50, a: 0.28 },  // 植物標本園雪景
    { x: 780, y: 322, rx: 76, ry: 42, a: 0.24 },  // 主圖屋頂積雪
    { x: 256, y: 600, rx: 78, ry: 62, a: 0.22 },  // 思源湖畔草坪霜雪
    { x: 1090, y: 78, rx: 115, ry: 52, a: 0.28 }, // 農生試驗田薄雪
    { x: 1275, y: 78, rx: 85, ry: 52, a: 0.32 },  // 溫室屋頂薄雪
    { x: 350, y: 76, rx: 95, ry: 55, a: 0.22 },   // 西區宿舍草坪薄雪
    { x: 1030, y: 330, rx: 55, ry: 42, a: 0.26 }, // 東區林地薄雪
    { x: 1235, y: 330, rx: 45, ry: 40, a: 0.26 }
  ];

  const flowParticles = [];
  const snowParticles = [];
  const highwayCars = [];

  const BUS_ROUTES = [
    [
      { x: 540, y: 408 }, { x: 1300, y: 408 }, { x: 1300, y: 148 },
      { x: 962, y: 148 }, { x: 962, y: 408 }, { x: 734, y: 408 },
      { x: 734, y: 748 }, { x: 540, y: 748 }
    ],
    [
      { x: 162, y: 408 }, { x: 462, y: 408 }, { x: 462, y: 258 }, { x: 162, y: 258 }
    ]
  ];
  const campusBuses = [
    { routeIdx: 0, t: 0.05, speed: 0.00075 },
    { routeIdx: 0, t: 0.55, speed: 0.00075 },
    { routeIdx: 1, t: 0.30, speed: 0.00095 }
  ];

  function initParticles() {
    ZONES_REGIONS.forEach((z) => {
      zoneAnim[z.id] = {
        hoverAlpha: 0,
        displayKw: 1000,
        loadRatio: 0.4
      };
    });

    // 110 顆多層景深白雪粒子（含前景六角晶體雪花與中遠景柔白雪點）
    for (let i = 0; i < 110; i++) {
      const layer = Math.random();
      snowParticles.push({
        x: Math.random() * LOGICAL_W,
        y: Math.random() * LOGICAL_H,
        vx: (Math.random() - 0.35) * 0.45,
        vy: 0.55 + layer * 1.15,
        radius: 1.6 + layer * 3.2,
        alpha: 0.42 + layer * 0.52,
        crystal: layer > 0.78, // 前景大雪花繪製精緻晶體十字星芒
        phase: Math.random() * Math.PI * 2
      });
    }

    for (let i = 0; i < 10; i++) {
      highwayCars.push({
        y: Math.random() * LOGICAL_H,
        dir: i % 2 === 0 ? 1 : -1,
        speed: 1.4 + Math.random() * 0.8
      });
    }
  }

  function spawnEnergyParticles() {
    if (!sim || flowParticles.length > 100) return;
    const h = Math.round(displayHour) % 24;

    if (policies.rooftop_pv > 0 && h >= 9 && h <= 16 && Math.random() < 0.45) {
      const targets = [
        { x: 86, y: 500 },
        { x: 780, y: 325 },
        { x: 614, y: 468 },
        { x: 300, y: 110 },
        { x: 808, y: 586 }
      ];
      const tgt = targets[Math.floor(Math.random() * targets.length)];
      flowParticles.push({
        x0: tgt.x + (Math.random() - 0.5) * 200,
        y0: Math.max(24, tgt.y - 140),
        x1: tgt.x,
        y1: tgt.y,
        t: 0,
        speed: 0.014 + Math.random() * 0.006,
        color: '#facc15',
        radius: 3.8
      });
    }

    if (policies.waste_heat > 0 && Math.random() < 0.30) {
      const toDorm = Math.random() < 0.5;
      flowParticles.push({
        x0: 1030, y0: 610,
        x1: toDorm ? 620 : 780,
        y1: toDorm ? 470 : 330,
        t: 0,
        speed: 0.012,
        color: '#fb923c',
        radius: 3.6
      });
    }

    if ((policies.ebike_night > 0 || policies.battery_swap > 0) && h >= 0 && h <= 5 && Math.random() < 0.46) {
      const toWest = Math.random() < 0.52;
      flowParticles.push({
        x0: 734, y0: 755,
        x1: toWest ? 300 : 605,
        y1: toWest ? 320 : 475,
        t: 0,
        speed: 0.014,
        color: '#38bdf8',
        radius: 3.8
      });
    }

    if (policies.battery_swap > 0 && h >= 18 && h <= 21 && Math.random() < 0.36) {
      const fromWest = Math.random() < 0.5;
      flowParticles.push({
        x0: fromWest ? 380 : 605,
        y0: fromWest ? 325 : 475,
        x1: 808, y1: 586,
        t: 0,
        speed: 0.013,
        color: '#34d399',
        radius: 4.0
      });
    }
  }

  function tracePolygon(c, pts) {
    c.beginPath();
    pts.forEach(([x, y], idx) => {
      if (idx === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.closePath();
  }

  function roundRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function drawPolyCornerBrackets(c, pts, color, pulse, lw) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pts.forEach(([x, y]) => {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    });
    const x = minX - pulse;
    const y = minY - pulse;
    const w = (maxX - minX) + pulse * 2;
    const h = (maxY - minY) + pulse * 2;
    const len = Math.min(20, w * 0.25, h * 0.25);

    c.save();
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.lineCap = 'round';
    c.shadowColor = color;
    c.shadowBlur = 14;

    c.beginPath();
    c.moveTo(x, y + len); c.lineTo(x, y); c.lineTo(x + len, y);
    c.moveTo(x + w - len, y); c.lineTo(x + w, y); c.lineTo(x + w, y + len);
    c.moveTo(x + w, y + h - len); c.lineTo(x + w, y + h); c.lineTo(x + w - len, y + h);
    c.moveTo(x + len, y + h); c.lineTo(x, y + h); c.lineTo(x, y + h - len);
    c.stroke();
    c.restore();
  }

  // 繪製精緻六角雪花晶體
  function drawSnowCrystal(c, x, y, r, rot, alpha) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
    c.lineWidth = 1.25;
    c.beginPath();
    for (let k = 0; k < 3; k++) {
      const ang = (k * Math.PI) / 3;
      const dx = Math.cos(ang) * r;
      const dy = Math.sin(ang) * r;
      c.moveTo(-dx, -dy);
      c.lineTo(dx, dy);
    }
    c.stroke();
    c.restore();
  }

  function getNightFactor(hr) {
    const h = ((hr % 24) + 24) % 24;
    if (h >= 9 && h <= 16) return 0.0;
    if (h >= 21 || h <= 4) return 1.0;
    if (h > 4 && h < 9) return 1.0 - (h - 4) / 5;
    return (h - 16) / 5;
  }

  function pointInPolygon(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1];
      const xj = pts[j][0], yj = pts[j][1];
      const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function renderFrame(nowMs) {
    requestAnimationFrame(renderFrame);
    if (!canvas || !ctx || !sim) return;

    const nowSec = nowMs / 1000;

    let diffH = targetHour - displayHour;
    if (diffH < -12) diffH += 24;
    if (diffH > 12) diffH -= 24;
    displayHour = (displayHour + diffH * 0.16 + 24) % 24;

    const hIdx = Math.round(displayHour) % 24;
    const nightF = getNightFactor(displayHour);

    // 底圖冬夏濾鏡：冬季呈現清冷雪地色調，夏季呈現飽滿陽光綠意
    if (baseImgEl) {
      if (season === 'winter') {
        const bright = (1.05 - nightF * 0.28).toFixed(2);
        baseImgEl.style.filter = `brightness(${bright}) saturate(0.72) contrast(1.03) hue-rotate(-8deg)`;
      } else {
        const bright = (1.03 - nightF * 0.28).toFixed(2);
        baseImgEl.style.filter = `brightness(${bright}) saturate(1.10)`;
      }
    }

    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }

    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale((cw * dpr) / LOGICAL_W, (ch * dpr) / LOGICAL_H);

    // 1. 冬季專屬：校園雪地覆霜薄雪特效（草坪、樹冠、屋頂與四周邊緣銀白雪地層）
    if (season === 'winter') {
      // 全圖淡雅銀白冬雪薄霧層
      ctx.fillStyle = 'rgba(226, 238, 255, 0.13)';
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // 重點大草坪、園林與圓頂場館積雪覆霜漸變斑塊
      SNOW_BANKS.forEach((sb) => {
        ctx.save();
        ctx.translate(sb.x, sb.y);
        ctx.scale(1, sb.ry / sb.rx);
        const grad = ctx.createRadialGradient(0, 0, sb.rx * 0.1, 0, 0, sb.rx);
        grad.addColorStop(0, `rgba(248, 250, 252, ${sb.a})`);
        grad.addColorStop(0.65, `rgba(226, 232, 240, ${(sb.a * 0.55).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(226, 232, 240, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, sb.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // 道路兩側行道樹與校園四周積雪白霜邊框
      const topFrost = ctx.createLinearGradient(0, 0, 0, 48);
      topFrost.addColorStop(0, 'rgba(241, 245, 249, 0.36)');
      topFrost.addColorStop(1, 'rgba(241, 245, 249, 0)');
      ctx.fillStyle = topFrost;
      ctx.fillRect(0, 0, LOGICAL_W, 48);
    }

    // 2. 夜晚深藍光影層
    if (nightF > 0.02) {
      ctx.fillStyle = `rgba(6, 14, 34, ${(nightF * 0.35).toFixed(3)})`;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    }

    // 3. 遊戲聚光燈遮罩（懸停或選中某區時，周圍微暗凸顯目標區）
    const activeFocusZoneId = hoveredZoneId || (selectedZoneId !== 'ALL' ? selectedZoneId : null);
    if (activeFocusZoneId || dimmedZones.size > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, LOGICAL_W, LOGICAL_H);

      ZONES_REGIONS.forEach((z) => {
        const keepLit = activeFocusZoneId
          ? (z.id === activeFocusZoneId || z.id === selectedZoneId)
          : dimmedZones.has(z.id);
        if (keepLit) {
          z.polygons.forEach((pts) => {
            pts.forEach(([x, y], idx) => {
              if (idx === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.closePath();
          });
        }
      });

      ctx.fillStyle = 'rgba(4, 9, 22, 0.42)';
      ctx.fill('evenodd');
      ctx.restore();
    }

    // 4. 湖面動態水波紋
    const lakeCenters = [
      { x: 256, y: 590, rx: 38, ry: 26 },
      { x: 616, y: 322, rx: 42, ry: 28 },
      { x: 778, y: 210, rx: 32, ry: 18 },
      { x: 1052, y: 550, rx: 22, ry: 40 }
    ];
    lakeCenters.forEach((lk, idx) => {
      const wave = (nowSec * 0.55 + idx * 0.28) % 1;
      ctx.beginPath();
      ctx.ellipse(lk.x, lk.y, lk.rx * (0.35 + wave * 0.65), lk.ry * (0.35 + wave * 0.65), 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(224, 242, 254, ${(0.52 * (1 - wave)).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    });

    // 5. S4 車流與校園「交大紅」純電校巴動畫
    highwayCars.forEach((car) => {
      car.y += car.dir * car.speed;
      if (car.y > LOGICAL_H) car.y = 0;
      if (car.y < 0) car.y = LOGICAL_H;
      ctx.save();
      ctx.fillStyle = car.dir > 0 ? '#fef08a' : '#fb7185';
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 7;
      ctx.fillRect(car.dir > 0 ? 482 : 508, car.y, 3.5, 9);
      ctx.restore();
    });

    campusBuses.forEach((bus) => {
      bus.t = (bus.t + bus.speed) % 1;
      const route = BUS_ROUTES[bus.routeIdx];
      const segs = route.length;
      const scaled = bus.t * segs;
      const idx = Math.floor(scaled);
      const frac = scaled - idx;
      const p0 = route[idx];
      const p1 = route[(idx + 1) % segs];
      const bx = p0.x + (p1.x - p0.x) * frac;
      const by = p0.y + (p1.y - p0.y) * frac;

      ctx.save();
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 9;
      ctx.fillStyle = '#dc2626';
      roundRectPath(ctx, bx - 9, by - 5, 18, 10, 3);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(bx - 5, by - 2.5, 10, 3);
      ctx.restore();
    });

    // 6. 9 大分區專屬主題色高亮選框（每個建築群懸停與選中均呈現各自專屬色，不再清一色藍！）
    ZONES_REGIONS.forEach((z) => {
      const zr = sim.zoneResults[z.id];
      const anim = zoneAnim[z.id];
      const isHovered = hoveredZoneId === z.id;
      const isSelected = selectedZoneId === z.id;

      anim.hoverAlpha += ((isHovered || isSelected ? 1 : 0) - anim.hoverAlpha) * 0.22;

      const curKw = zr.adjKw[hIdx];
      const baseKw = zr.baseKw[hIdx];
      const diff = curKw - baseKw;
      const peakKw = Math.max(...zr.baseKw, 500);
      anim.displayKw += (curKw - anim.displayKw) * 0.22;
      anim.loadRatio += (Math.min(1, curKw / peakKw) - anim.loadRatio) * 0.2;

      z.polygons.forEach((pts) => {
        ctx.save();
        tracePolygon(ctx, pts);

        if (isSelected) {
          const pulseAlpha = 0.24 + Math.sin(nowSec * 4) * 0.05;
          ctx.fillStyle = hexToRgba(z.color, pulseAlpha.toFixed(2));
          ctx.fill();
          ctx.shadowColor = z.color;
          ctx.shadowBlur = 20;
          ctx.strokeStyle = z.color;
          ctx.lineWidth = 3.8;
          ctx.stroke();
          // 疊加一層細亮白芯線強化選中鎖定感
          ctx.shadowBlur = 0;
          ctx.strokeStyle = 'rgba(255,255,255,0.72)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        } else if (isHovered) {
          ctx.fillStyle = hexToRgba(z.color, 0.22);
          ctx.fill();
          ctx.shadowColor = z.color;
          ctx.shadowBlur = 16;
          ctx.strokeStyle = z.color;
          ctx.lineWidth = 3.0;
          ctx.stroke();
        } else {
          if (diff < -45) {
            ctx.fillStyle = hexToRgba(z.color, 0.07);
            ctx.fill();
          }
          ctx.strokeStyle = hexToRgba(z.color, 0.45);
          ctx.setLineDash([6, 5]);
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.restore();

        if (isHovered || isSelected) {
          const pulse = Math.sin(nowSec * 5.2) * 3;
          drawPolyCornerBrackets(ctx, pts, z.color, 4 + pulse, isSelected ? 3.2 : 2.8);
        }
      });

      if (diff < -45) {
        const wave = (nowSec * 0.8 + z.badgePos.x * 0.01) % 1;
        ctx.beginPath();
        ctx.arc(z.badgePos.x, z.badgePos.y, 20 + wave * 54, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(z.color, (0.62 * (1 - wave)).toFixed(2));
        ctx.lineWidth = 2.1;
        ctx.stroke();
      }

      if (isSelected) {
        ctx.save();
        ctx.translate(z.badgePos.x, z.badgePos.y);
        ctx.rotate(nowSec * 1.1);
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(z.color, 0.85);
        ctx.setLineDash([11, 7]);
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }
    });

    // 7. 微網即時流動能量粒子
    spawnEnergyParticles();
    for (let i = flowParticles.length - 1; i >= 0; i--) {
      const pt = flowParticles[i];
      pt.t += pt.speed;
      if (pt.t >= 1) {
        flowParticles.splice(i, 1);
        continue;
      }
      const mx = (pt.x0 + pt.x1) / 2;
      const my = Math.min(pt.y0, pt.y1) - 38;
      const u = 1 - pt.t;
      const px = u * u * pt.x0 + 2 * u * pt.t * mx + pt.t * pt.t * pt.x1;
      const py = u * u * pt.y0 + 2 * u * pt.t * my + pt.t * pt.t * pt.y1;

      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, pt.radius, 0, Math.PI * 2);
      ctx.fillStyle = pt.color;
      ctx.shadowColor = pt.color;
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.restore();
    }

    // 8. 9 大分區懸浮戰術數據銘牌
    ZONES_REGIONS.forEach((z) => {
      const zr = sim.zoneResults[z.id];
      const anim = zoneAnim[z.id];
      const isHovered = hoveredZoneId === z.id;
      const isSelected = selectedZoneId === z.id;
      const diff = zr.adjKw[hIdx] - zr.baseKw[hIdx];

      const lift = isSelected ? 5 : (isHovered ? 3.5 : 0);
      const tagW = 160;
      const tagH = 29;
      const tx = z.badgePos.x - tagW / 2;
      const ty = z.badgePos.y - tagH / 2 - lift;

      ctx.save();
      ctx.shadowColor = isHovered || isSelected ? z.color : 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = isHovered || isSelected ? 14 : 10;
      ctx.fillStyle = isSelected ? 'rgba(15, 23, 42, 0.96)' : 'rgba(8, 13, 26, 0.90)';
      roundRectPath(ctx, tx, ty, tagW, tagH, 8);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = z.color;
      ctx.lineWidth = isSelected ? 2.5 : (isHovered ? 2.2 : 1.5);
      ctx.stroke();

      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.fillRect(tx + 8, ty + 22.5, tagW - 16, 3.2);
      ctx.fillStyle = z.color;
      ctx.fillRect(tx + 8, ty + 22.5, Math.max(8, (tagW - 16) * anim.loadRatio), 3.2);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 10.5px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${zr.icon} ${z.label}`, tx + 7, ty + 15.5);

      ctx.fillStyle = diff < -30 ? '#6ee7b7' : '#e2e8f0';
      ctx.font = '800 11px Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(anim.displayKw).toLocaleString()}kW`, tx + tagW - 7, ty + 15.5);

      let bubble = null;
      if (diff < -40) {
        bubble = { txt: `⚡ 削峰 ${diff}kW`, bg: 'rgba(6, 95, 70, 0.94)', border: z.color, col: '#ecfdf5' };
      } else if (diff > 40) {
        bubble = { txt: `☀️ 錯峰蓄能 +${diff}kW`, bg: 'rgba(12, 74, 110, 0.94)', border: z.color, col: '#e0f2fe' };
      } else if (z.id === 'medical_lab') {
        bubble = { txt: `🔒 24H紅線保供`, bg: 'rgba(59, 7, 100, 0.92)', border: '#c084fc', col: '#f3e8ff' };
      }

      if (bubble) {
        const bob = Math.sin(nowSec * 3.2 + z.badgePos.x) * 2.5;
        const bw = 112;
        const bx = z.badgePos.x - bw / 2;
        const by = ty - 20 + bob;
        ctx.fillStyle = bubble.bg;
        roundRectPath(ctx, bx, by, bw, 17, 8.5);
        ctx.fill();
        ctx.strokeStyle = bubble.border;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = bubble.col;
        ctx.font = '700 9.5px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(bubble.txt, bx + bw / 2, by + 12);
      }
      ctx.restore();
    });

    // 9. 冬季漫天純白飄雪粒子（雪花晶體＋柔光雪點）｜ 夏季湖系冷島水霧
    snowParticles.forEach((sp) => {
      if (season === 'winter') {
        sp.x += sp.vx + Math.sin(nowSec * 1.4 + sp.phase) * 0.45;
        sp.y += sp.vy;
        if (sp.x > LOGICAL_W) sp.x = 0;
        if (sp.x < 0) sp.x = LOGICAL_W;
        if (sp.y > LOGICAL_H) {
          sp.y = -6;
          sp.x = Math.random() * LOGICAL_W;
        }

        if (sp.crystal) {
          drawSnowCrystal(ctx, sp.x, sp.y, sp.radius * 1.25, nowSec * 0.8 + sp.phase, sp.alpha);
        } else {
          ctx.save();
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.radius * 0.72, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${sp.alpha.toFixed(2)})`;
          ctx.shadowColor = '#ffffff';
          ctx.shadowBlur = 5;
          ctx.fill();
          ctx.restore();
        }
      } else if (policies.lake_microclimate > 0 && sp.crystal) {
        sp.y -= sp.vy * 0.35;
        if (sp.y < 0) sp.y = LOGICAL_H;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.radius * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(125, 211, 252, 0.24)';
        ctx.fill();
      }
    });

    ctx.restore();
  }

  function hitTestZone(clientX, clientY) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const lx = ((clientX - rect.left) / rect.width) * LOGICAL_W;
    const ly = ((clientY - rect.top) / rect.height) * LOGICAL_H;

    for (let i = ZONES_REGIONS.length - 1; i >= 0; i--) {
      const z = ZONES_REGIONS[i];
      if (Math.abs(lx - z.badgePos.x) <= 82 && Math.abs(ly - z.badgePos.y) <= 18) {
        return z.id;
      }
    }

    const priorityOrder = ['canteen', 'library', 'east_teach', 'west_teach', 'east_dorm', 'west_dorm', 'sports', 'ecology', 'medical_lab'];
    for (const zid of priorityOrder) {
      const z = ZONES_REGIONS.find((item) => item.id === zid);
      if (!z) continue;
      for (const pts of z.polygons) {
        if (pointInPolygon(lx, ly, pts)) {
          return z.id;
        }
      }
    }
    return null;
  }

  function init(canvasEl, cb) {
    canvas = canvasEl;
    ctx = canvas.getContext('2d');
    baseImgEl = document.getElementById('campusBaseImg');
    callbacks = cb || {};
    initParticles();

    canvas.addEventListener('mousemove', (e) => {
      const hit = hitTestZone(e.clientX, e.clientY);
      canvas.style.cursor = hit ? 'pointer' : 'default';
      hoveredZoneId = hit;
      if (callbacks.onHoverZone) callbacks.onHoverZone(hit, e);
    });

    canvas.addEventListener('mouseleave', () => {
      hoveredZoneId = null;
      if (callbacks.onHoverZone) callbacks.onHoverZone(null, null);
    });

    canvas.addEventListener('click', (e) => {
      const hit = hitTestZone(e.clientX, e.clientY);
      if (callbacks.onSelectZone) callbacks.onSelectZone(hit);
    });

    requestAnimationFrame(renderFrame);
  }

  function updateState(next) {
    if (next.sim) sim = next.sim;
    if (typeof next.hour === 'number') targetHour = next.hour;
    if (next.season) season = next.season;
    if (next.policies) policies = next.policies;
    if (next.selectedZoneId) selectedZoneId = next.selectedZoneId;
    if (next.dimmedZones) dimmedZones = new Set(next.dimmedZones);
  }

  return { init, updateState };
})();
