// 上海交大閔行校區「原創俯視遊戲沙盤 ＋ 冬季雪地特效 ＋ 九色專屬高亮 ＋ 24H與全年12個月雙維度模擬」主控程式

(function () {
  const state = {
    season: 'winter',
    currentHour: 19,
    selectedZoneId: 'ALL',
    hoveredZoneId: null,
    hudChartMode: '24h', // '24h' | 'year'
    hoveredMonthIdx: null,
    dormRegime: 'vpp_coin',
    playing: false,
    playTimer: null,
    policies: {}
  };

  let latestSimResult = null;

  let animBaseSeries = null;
  let animAdjSeries = null;
  let animGreenSeries = null;
  let chartRafId = null;

  function applyPreset(presetName) {
    window.SJTU_DATA.pillars.forEach((pillar) => {
      pillar.policies.forEach((pol) => {
        if (presetName === 'baseline' || presetName === 'forced') {
          state.policies[pol.id] = pol.defaultVal;
        } else if (presetName === 'heavy_battery') {
          state.policies[pol.id] = pol.id === 'li_battery' ? 25 : 0;
        } else if (presetName === 'optimal') {
          state.policies[pol.id] = pol.optimalVal;
        }
      });
    });

    if (presetName === 'baseline' || presetName === 'heavy_battery') {
      state.dormRegime = 'none';
    } else if (presetName === 'forced') {
      state.dormRegime = 'forced';
    } else if (presetName === 'optimal') {
      state.dormRegime = 'vpp_coin';
    }

    syncControlsFromState();
    renderAll();
  }

  function initHourTicks() {
    const grid = document.getElementById('hourTicksGrid');
    let html = '';
    for (let h = 0; h < 24; h++) {
      html += `<button class="hour-tick-btn" id="htick-${h}" data-hour="${h}">${String(h).padStart(2, '0')}:00</button>`;
    }
    grid.innerHTML = html;

    grid.querySelectorAll('.hour-tick-btn').forEach((btn) => {
      btn.addEventListener('click', () => setHour(Number(btn.dataset.hour)));
    });
  }

  function setHour(h) {
    state.currentHour = h;
    document.getElementById('timeSlider').value = h;
    document.getElementById('hourReadout').textContent = `${String(h).padStart(2, '0')}:00`;
    renderAll();
  }

  function positionTooltip(e) {
    const tooltip = document.getElementById('mapTooltip');
    const pad = 16;
    let left = e.clientX + pad;
    let top = e.clientY + pad;
    const rect = tooltip.getBoundingClientRect();

    if (left + rect.width > window.innerWidth - 12) {
      left = e.clientX - rect.width - pad;
    }
    if (top + rect.height > window.innerHeight - 12) {
      top = e.clientY - rect.height - pad;
    }
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  }

  function updateTooltipContent(zoneId) {
    if (!latestSimResult || !zoneId) return;
    const zr = latestSimResult.zoneResults[zoneId];
    if (!zr) return;

    const h = state.currentHour;
    const curAdj = zr.adjKw[h];
    const curBase = zr.baseKw[h];
    const curDiff = curAdj - curBase;
    const ya = zr.annual;

    const tooltip = document.getElementById('mapTooltip');
    tooltip.style.borderColor = zr.color;
    tooltip.style.boxShadow = `0 16px 38px rgba(0, 0, 0, 0.85), 0 0 16px ${zr.color}55`;

    let diffHtml = `<span style="color:#94a3b8">與基線持平</span>`;
    if (curDiff < -15) {
      diffHtml = `<span style="color:#34d399">▼ ${curDiff} kW (VPP削峰/節電)</span>`;
    } else if (curDiff > 15) {
      diffHtml = `<span style="color:#38bdf8">▲ +${curDiff} kW (錯峰蓄能/填谷)</span>`;
    }

    tooltip.innerHTML = `
      <div class="tt-header">
        <span class="tt-title" style="color:${zr.color}">${zr.icon} ${zr.name}</span>
        <span class="tt-area">${(zr.areaSqm / 10000).toFixed(1)} 萬㎡</span>
      </div>
      <div class="tt-landmarks">📍 ${zr.landmarks}</div>
      <div class="tt-metrics">
        <div>
          <div class="tt-m-label">${String(h).padStart(2, '0')}:00 即時功率</div>
          <div class="tt-m-val">${curAdj.toLocaleString()} kW</div>
          <div style="font-size:10px;margin-top:2px">${diffHtml}</div>
        </div>
        <div>
          <div class="tt-m-label">單日累計用電</div>
          <div class="tt-m-val">${(zr.adjDayKwh / 10000).toFixed(2)} 萬度/日</div>
          <div style="font-size:10px;color:#94a3b8;margin-top:2px">佔全校 ${ya.campusSharePct}%</div>
        </div>
      </div>
      <div style="background:rgba(15,23,42,0.9);border:1px solid ${zr.color}55;border-radius:7px;padding:6px 8px;margin-bottom:6px;font-size:11px">
        <div style="display:flex;justify-content:space-between;color:#e2e8f0;font-weight:700">
          <span>📅 全年總用電：${ya.yearAdjManKwh.toLocaleString()} 萬度/年</span>
          <span style="color:#6ee7b7">減碳 ${ya.yearCarbonSavedTons.toLocaleString()} 噸/年</span>
        </div>
        <div style="font-size:10px;color:#94a3b8;margin-top:1px">
          基線 ${ya.yearBaseManKwh.toLocaleString()} 萬度/年 · 全年省電 ${ya.yearSavedManKwh >= 0 ? ya.yearSavedManKwh : 0} 萬度
        </div>
      </div>
      <div class="tt-click-hint" style="color:${zr.color}">🖱️ 點擊鎖定專屬色框線並展開 24H＋全年數據艙</div>
    `;
  }

  // 右上角選中建築 HUD 數據艙（含 24H 與 全年1-12月 一鍵切換迷你圖）
  function renderBuildingHudInspector(sim) {
    const hud = document.getElementById('buildingHudInspector');
    if (state.selectedZoneId === 'ALL') {
      hud.classList.remove('open');
      return;
    }

    const zr = sim.zoneResults[state.selectedZoneId];
    if (!zr) return;
    hud.classList.add('open');
    hud.style.borderColor = zr.color;
    hud.style.boxShadow = `0 18px 42px rgba(0, 0, 0, 0.85), 0 0 22px ${zr.color}38`;

    const h = state.currentHour;
    const curAdj = zr.adjKw[h];
    const curBase = zr.baseKw[h];
    const diff = curAdj - curBase;
    const ya = zr.annual;
    const dayDiff = zr.adjDayKwh - zr.baseDayKwh;

    const titleEl = document.getElementById('hudZoneTitle');
    titleEl.textContent = `${zr.icon} ${zr.name}`;
    titleEl.style.color = zr.color;

    document.getElementById('hudZoneArea').textContent = `建築面積 ${(zr.areaSqm / 10000).toFixed(1)} 萬㎡ · ${zr.pillarTag}`;
    document.getElementById('hudZoneLandmarks').textContent = `📍 涵蓋：${zr.landmarks}`;
    document.getElementById('hudHourLbl').textContent = `${String(h).padStart(2, '0')}:00 即時功率`;
    document.getElementById('hudInstantKw').textContent = `${curAdj.toLocaleString()} kW`;

    if (diff < -15) {
      document.getElementById('hudInstantDelta').innerHTML = `<span style="color:#34d399;font-weight:700">▼ ${diff} kW (削峰 ${Math.abs(Math.round((diff / curBase) * 100))}%)</span>`;
    } else if (diff > 15) {
      document.getElementById('hudInstantDelta').innerHTML = `<span style="color:#38bdf8;font-weight:700">▲ +${diff} kW (錯峰蓄能)</span>`;
    } else {
      document.getElementById('hudInstantDelta').innerHTML = `<span style="color:#94a3b8">基線運行 (${curBase.toLocaleString()} kW)</span>`;
    }

    document.getElementById('hudDayKwh').textContent = `${(zr.adjDayKwh / 10000).toFixed(2)} 萬度`;
    document.getElementById('hudDayShare').textContent =
      `單日 ${dayDiff <= 0 ? dayDiff.toLocaleString() : '+' + dayDiff.toLocaleString()} kWh`;

    document.getElementById('hudYearKwh').textContent = `${ya.yearAdjManKwh.toLocaleString()} 萬度/年`;
    document.getElementById('hudYearSaved').textContent =
      ya.yearSavedManKwh > 0.5
        ? `較基線省 ${ya.yearSavedManKwh} 萬度 (佔全校 ${ya.campusSharePct}%)`
        : `佔全校全年 ${ya.campusSharePct}% (移峰型負荷)`;

    document.getElementById('hudYearCarbon').textContent = `${ya.yearCarbonSavedTons.toLocaleString()} tCO₂/年`;
    document.getElementById('hudYearMoney').textContent = `年省電費與調峰收益 ~${ya.yearBillSavedWan} 萬元`;

    document.getElementById('hudZoneNote').textContent = zr.note;

    const tagsEl = document.getElementById('hudActiveTags');
    tagsEl.innerHTML = zr.activeTags.length
      ? zr.activeTags.map((t) => `<span class="badge-carbon" style="font-size:10px">${t}</span>`).join('')
      : `<span class="delta-pill delta-neutral">目前處於無政策基線狀態</span>`;

    const canvas = document.getElementById('hudMiniCanvas');
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 300;
    const ch = canvas.clientHeight || 92;
    canvas.width = w * dpr;
    canvas.height = ch * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, ch);

    const padX = 8;
    const padY = 8;
    const pw = w - padX * 2;
    const ph = ch - padY * 2 - 11;

    if (state.hudChartMode === '24h') {
      document.getElementById('hudMiniPeakTxt').textContent = `峰值 ${Math.max(...zr.adjKw).toLocaleString()} kW`;
      const maxVal = Math.max(...zr.baseKw, ...zr.adjKw) * 1.12;
      const xOf = (i) => padX + (i / 23) * pw;
      const yOf = (v) => padY + ph - (v / maxVal) * ph;

      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      zr.baseKw.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      zr.adjKw.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
      ctx.strokeStyle = zr.color;
      ctx.lineWidth = 2.3;
      ctx.stroke();

      const cx = xOf(h);
      const cy = yOf(zr.adjKw[h]);
      ctx.beginPath();
      ctx.moveTo(cx, padY);
      ctx.lineTo(cx, padY + ph);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();

      ctx.fillStyle = '#64748b';
      ctx.font = '9.5px Consolas, monospace';
      ctx.textAlign = 'center';
      [0, 6, 12, 18, 23].forEach((hr) => {
        ctx.fillText(`${String(hr).padStart(2, '0')}h`, xOf(hr), ch - 2);
      });
    } else {
      // HUD 內嵌 1–12 月全年柱狀對比迷你圖
      document.getElementById('hudMiniPeakTxt').textContent = `基線 ${ya.yearBaseManKwh}萬度/年`;
      const maxM = Math.max(...ya.monthlyBaseMan, ...ya.monthlyAdjMan, 1) * 1.12;
      const colW = pw / 12;

      for (let m = 0; m < 12; m++) {
        const bx = padX + m * colW + 2;
        const bw = (colW - 5) / 2;
        const hBase = (ya.monthlyBaseMan[m] / maxM) * ph;
        const hAdj = (ya.monthlyAdjMan[m] / maxM) * ph;

        ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.fillRect(bx, padY + ph - hBase, bw, hBase);

        ctx.fillStyle = zr.color;
        ctx.fillRect(bx + bw + 1, padY + ph - hAdj, bw, hAdj);

        if (m % 2 === 0 || m === 11) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '9px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${m + 1}月`, bx + bw, ch - 2);
        }
      }
    }
  }

  function renderTimelineAndHudBar(sim) {
    const h = state.currentHour;
    const isWin = state.season === 'winter';

    let skyEmoji = isWin ? '❄️' : '🌙';
    let sceneText = '深夜低谷時段 · 藍色風電電流湧入東西區車棚 5 折自動充電，園林 20% 微光護鳥';
    if (h >= 6 && h <= 7) {
      skyEmoji = '🌅';
      sceneText = '清晨甦醒 · 九大食堂早點備餐與早八教學樓啟動';
    } else if (h >= 8 && h <= 10) {
      skyEmoji = isWin ? '❄️' : '🌤️';
      sceneText = '上午滿課高峰 · 東上中下院、主圖與科研實驗樓全面運行';
    } else if (h >= 11 && h <= 15) {
      skyEmoji = '☀️';
      sceneText = '午間綠電黃金期 · 金色光電粒子流向致遠泳池、宿舍水箱與光伏車棚蓄能！';
    } else if (h >= 16 && h <= 17) {
      skyEmoji = '🌇';
      sceneText = '傍晚下課過渡 · 九大食堂晚餐開火，冷庫與泳池切換停機保溫';
    } else if (h >= 18 && h <= 21) {
      skyEmoji = '🔥';
      sceneText = '上海電網晚尖峰 · 分區削峰能量波擴散、換電櫃 V2G 反向供電、寢室響應賺雞腿券！';
    } else if (h >= 22) {
      skyEmoji = isWin ? '❄️' : '🌙';
      sceneText = '夜間洗浴高峰 · 宿舍午後預熱保溫水箱供熱水，鎖定不開高耗能電輔熱';
    }

    document.getElementById('skyIcon').textContent = skyEmoji;
    document.getElementById('timeSceneHint').textContent = sceneText;

    document.getElementById('hudLiveMw').textContent = `${(sim.netGridKw[h] / 1000).toFixed(2)} MW`;
    document.getElementById('hudShavedMw').textContent = `-${sim.kpis.maxPeakShavedMw.toFixed(2)} MW`;
    document.getElementById('hudAnnualYi').textContent = `${(sim.annual.annualNetManTotal / 10000).toFixed(2)} 億度`;
    document.getElementById('hudCarbonTons').textContent = `${(sim.annual.annualTotalCarbonSavedTons / 10000).toFixed(2)} 萬噸`;
    document.getElementById('hudComfort').textContent = `${sim.kpis.comfortScore} 分`;

    for (let i = 0; i < 24; i++) {
      const tick = document.getElementById(`htick-${i}`);
      if (!tick) continue;
      const tier = sim.seasonData.tariffTier[i];
      tick.className = `hour-tick-btn tier-${tier}${i === h ? ' active' : ''}`;
    }

    if (state.hoveredZoneId) {
      updateTooltipContent(state.hoveredZoneId);
    }
    renderBuildingHudInspector(sim);

    window.SJTUGameMap.updateState({
      sim,
      hour: state.currentHour,
      season: state.season,
      policies: state.policies,
      selectedZoneId: state.selectedZoneId
    });
  }

  function initPillarControls() {
    const container = document.getElementById('pillarsContainer');
    container.innerHTML = '';

    window.SJTU_DATA.pillars.forEach((pillar) => {
      const card = document.createElement('div');
      card.className = 'pillar-card';
      card.style.setProperty('--pillar-color', pillar.themeColor);

      let policiesHtml = '';
      pillar.policies.forEach((pol) => {
        let badgeClass = 'badge-both';
        if (pol.tagType === 'vpp') badgeClass = 'badge-vpp';
        else if (pol.tagType === 'dual_carbon') badgeClass = 'badge-carbon';
        else if (pol.tagType === 'contrast') badgeClass = 'badge-contrast';

        policiesHtml += `
          <div class="policy-item" data-zones="${pol.affectedZones.join(',')}">
            <div class="policy-head">
              <div class="policy-title">${pol.name}</div>
              <div class="policy-val-box" id="val-${pol.id}">${state.policies[pol.id]}${pol.unit}</div>
            </div>
            <div class="policy-badges">
              <span class="${badgeClass}">${pol.categoryTag}</span>
              <span class="lecture-pill">${pol.lectureTag}</span>
            </div>
            <input
              type="range"
              class="policy-slider"
              id="slider-${pol.id}"
              data-policy-id="${pol.id}"
              data-unit="${pol.unit}"
              min="${pol.min}"
              max="${pol.max}"
              step="${pol.step}"
              value="${state.policies[pol.id]}"
            />
            <div class="policy-desc">${pol.desc}</div>
          </div>
        `;
      });

      card.innerHTML = `
        <div class="pillar-top">
          <div>
            <div class="pillar-name"><span>${pillar.icon}</span><span>${pillar.name}</span></div>
            <div class="pillar-sub">${pillar.subtitle}</div>
          </div>
          <span class="pillar-carbon-pill" id="pillar-carbon-${pillar.id}">減碳 0.0 t/日</span>
        </div>
        <div class="policy-list">${policiesHtml}</div>
      `;

      container.appendChild(card);
    });

    container.querySelectorAll('.policy-slider').forEach((slider) => {
      slider.addEventListener('input', (e) => {
        const id = e.target.dataset.policyId;
        const val = Number(e.target.value);
        state.policies[id] = val;
        document.getElementById(`val-${id}`).textContent = `${val}${e.target.dataset.unit}`;
        renderAll();
      });
    });

    container.querySelectorAll('.policy-item').forEach((item) => {
      item.addEventListener('mouseenter', () => {
        const zones = (item.dataset.zones || '').split(',').filter(Boolean);
        window.SJTUGameMap.updateState({ dimmedZones: zones });
      });
      item.addEventListener('mouseleave', () => {
        window.SJTUGameMap.updateState({ dimmedZones: [] });
      });
    });
  }

  function syncControlsFromState() {
    window.SJTU_DATA.pillars.forEach((pillar) => {
      pillar.policies.forEach((pol) => {
        const slider = document.getElementById(`slider-${pol.id}`);
        const valEl = document.getElementById(`val-${pol.id}`);
        if (slider && valEl) {
          slider.value = state.policies[pol.id];
          valEl.textContent = `${state.policies[pol.id]}${pol.unit}`;
        }
      });
    });

    document.querySelectorAll('.regime-btn').forEach((btn) => {
      const isAct = btn.dataset.regime === state.dormRegime;
      btn.classList.toggle('active', isAct);
      btn.classList.toggle('forced-mode', isAct && state.dormRegime === 'forced');
    });
  }

  function initZoneSelectorPills() {
    const bar = document.getElementById('zoneSelectorPills');
    let html = `<button class="zone-pill active" data-zone-id="ALL">🏫 全校總覽（24H＋全年1.9億度總帳）</button>`;
    window.SJTU_DATA.zones.forEach((z) => {
      html += `<button class="zone-pill" data-zone-id="${z.id}" style="--z-col:${z.color}">${z.icon} ${z.shortName}</button>`;
    });
    bar.innerHTML = html;

    bar.querySelectorAll('.zone-pill').forEach((btn) => {
      btn.addEventListener('click', () => selectZone(btn.dataset.zoneId));
    });
  }

  function selectZone(zoneId) {
    state.selectedZoneId = zoneId;
    document.querySelectorAll('.zone-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.zoneId === zoneId);
    });
    animBaseSeries = null;
    animAdjSeries = null;
    renderAll();
  }

  // 左圖：24H 逐時曲線平滑渲染
  function triggerSmoothChartRender(sim) {
    const isAll = state.selectedZoneId === 'ALL';
    const zr = isAll ? null : sim.zoneResults[state.selectedZoneId];
    const targetBase = isAll ? sim.baseTotalKw : zr.baseKw;
    const targetAdj = isAll ? sim.netGridKw : zr.adjKw;
    const targetGreen = isAll ? sim.pvKw.map((v, i) => v + sim.biogasKw[i]) : new Array(24).fill(0);

    const banner = document.getElementById('selectedZoneBanner');
    const h = state.currentHour;
    if (isAll) {
      const an = sim.annual;
      banner.innerHTML = `
        <div>
          <strong style="color:#f8fafc">🏫 當前對象：上海交大閔行校區（全校總覽）</strong>
          <span style="color:#94a3b8;margin-left:8px">全年基線 ${(an.annualBaseManTotal / 10000).toFixed(2)} 億度 ➔ 政策後外購 <b style="color:#38bdf8">${(an.annualNetManTotal / 10000).toFixed(2)} 億度/年</b>（省 ${an.annualSavedManTotal.toLocaleString()} 萬度/年）</span>
        </div>
        <div style="color:#6ee7b7;font-weight:700">
          全年總減碳 ${(an.annualTotalCarbonSavedTons / 10000).toFixed(2)} 萬噸 CO₂/年 | ${String(h).padStart(2, '0')}:00 功率 ${(sim.netGridKw[h] / 1000).toFixed(2)} MW
        </div>
      `;
    } else {
      const ya = zr.annual;
      banner.innerHTML = `
        <div>
          <strong style="color:${zr.color}">${zr.icon} 當前建築群：${zr.name}</strong>
          <span style="color:#cbd5e1;margin-left:8px">📅 全年基線 ${ya.yearBaseManKwh.toLocaleString()} 萬度 ➔ 政策後 <b style="color:${zr.color}">${ya.yearAdjManKwh.toLocaleString()} 萬度/年</b>（佔全校 ${ya.campusSharePct}%）</span>
        </div>
        <div style="display:flex;align-items:center;gap:10px">
          <span style="color:#6ee7b7;font-weight:700">該區全年減碳 ${ya.yearCarbonSavedTons.toLocaleString()} 噸/年 · 年省 ¥${ya.yearBillSavedWan}萬</span>
          <button id="backAllBtn" style="border:1px solid ${zr.color};background:rgba(30,41,59,0.8);color:#f8fafc;padding:2px 9px;border-radius:5px;cursor:pointer;font-size:11.5px">返回全校</button>
        </div>
      `;
      const backBtn = document.getElementById('backAllBtn');
      if (backBtn) backBtn.onclick = () => selectZone('ALL');
    }

    if (!animBaseSeries || !animAdjSeries) {
      animBaseSeries = targetBase.slice();
      animAdjSeries = targetAdj.slice();
      animGreenSeries = targetGreen.slice();
      drawChartFrame(sim, animBaseSeries, animAdjSeries, animGreenSeries);
      return;
    }

    if (chartRafId) cancelAnimationFrame(chartRafId);

    function stepMorph() {
      let maxDelta = 0;
      for (let i = 0; i < 24; i++) {
        animBaseSeries[i] += (targetBase[i] - animBaseSeries[i]) * 0.24;
        animAdjSeries[i] += (targetAdj[i] - animAdjSeries[i]) * 0.24;
        animGreenSeries[i] += (targetGreen[i] - animGreenSeries[i]) * 0.24;
        maxDelta = Math.max(
          maxDelta,
          Math.abs(targetAdj[i] - animAdjSeries[i]),
          Math.abs(targetBase[i] - animBaseSeries[i])
        );
      }
      drawChartFrame(sim, animBaseSeries, animAdjSeries, animGreenSeries);
      if (maxDelta > 4) {
        chartRafId = requestAnimationFrame(stepMorph);
      }
    }
    chartRafId = requestAnimationFrame(stepMorph);
  }

  function drawChartFrame(sim, baseSeries, adjSeries, greenSeries) {
    const canvas = document.getElementById('powerChartCanvas');
    const box = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const width = box.clientWidth;
    const height = box.clientHeight;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const isAll = state.selectedZoneId === 'ALL';
    const zr = isAll ? null : sim.zoneResults[state.selectedZoneId];
    const h = state.currentHour;

    const padL = 56;
    const padR = 16;
    const padT = 16;
    const padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const rawMax = Math.max(...baseSeries, ...adjSeries, 500) * 1.12;
    const yMax = Math.ceil(rawMax / 500) * 500;

    const xOf = (i) => padL + (i / 23) * plotW;
    const yOf = (val) => padT + plotH - (val / yMax) * plotH;

    const tierColors = {
      valley: 'rgba(16, 185, 129, 0.07)',
      flat: 'rgba(148, 163, 184, 0.03)',
      peak: 'rgba(245, 158, 11, 0.09)',
      critical: 'rgba(239, 68, 68, 0.17)'
    };

    const stepW = plotW / 23;
    for (let i = 0; i < 24; i++) {
      const tier = sim.seasonData.tariffTier[i];
      const left = i === 0 ? padL : xOf(i) - stepW / 2;
      const right = i === 23 ? padL + plotW : xOf(i) + stepW / 2;
      ctx.fillStyle = tierColors[tier];
      ctx.fillRect(left, padT, right - left, plotH);
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10.5px -apple-system, sans-serif';
    ctx.textAlign = 'right';

    for (let t = 0; t <= 5; t++) {
      const val = (yMax / 5) * t;
      const y = yOf(val);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(isAll ? `${(val / 1000).toFixed(1)} MW` : `${Math.round(val)} kW`, padL - 6, y + 4);
    }

    for (let i = 0; i < 23; i++) {
      ctx.beginPath();
      ctx.moveTo(xOf(i), yOf(baseSeries[i]));
      ctx.lineTo(xOf(i + 1), yOf(baseSeries[i + 1]));
      ctx.lineTo(xOf(i + 1), yOf(adjSeries[i + 1]));
      ctx.lineTo(xOf(i), yOf(adjSeries[i]));
      ctx.closePath();
      const avgDiff = (adjSeries[i] + adjSeries[i + 1]) - (baseSeries[i] + baseSeries[i + 1]);
      ctx.fillStyle = avgDiff <= 0 ? 'rgba(16, 185, 129, 0.25)' : 'rgba(56, 189, 248, 0.25)';
      ctx.fill();
    }

    if (isAll && greenSeries && Math.max(...greenSeries) > 5) {
      ctx.beginPath();
      ctx.moveTo(xOf(0), yOf(0));
      greenSeries.forEach((v, i) => ctx.lineTo(xOf(i), yOf(v)));
      ctx.lineTo(xOf(23), yOf(0));
      ctx.closePath();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.15)';
      ctx.fill();

      ctx.beginPath();
      greenSeries.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    baseSeries.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    const lineCol = isAll ? '#22d3ee' : zr.color;
    ctx.beginPath();
    adjSeries.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    adjSeries.forEach((v, i) => {
      ctx.beginPath();
      ctx.arc(xOf(i), yOf(v), i === h ? 5 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = i === h ? '#facc15' : lineCol;
      ctx.fill();
    });

    const curX = xOf(h);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, padT);
    ctx.lineTo(curX, padT + plotH);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.font = '10px Consolas, monospace';
    for (let i = 0; i < 24; i += 2) {
      ctx.fillText(`${String(i).padStart(2, '0')}h`, xOf(i), padT + plotH + 17);
    }
  }

  // 右圖：全年 12 個月（1月–12月）全校或選中建築群月度用電柱狀折線對比圖
  function renderAnnualChart(sim) {
    const canvas = document.getElementById('annualChartCanvas');
    if (!canvas) return;
    const box = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const width = box.clientWidth;
    const height = box.clientHeight;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const isAll = state.selectedZoneId === 'ALL';
    const zr = isAll ? null : sim.zoneResults[state.selectedZoneId];
    const an = sim.annual;

    const baseMonths = isAll ? an.campusMonthlyBaseMan : zr.annual.monthlyBaseMan;
    const adjMonths = isAll ? an.campusMonthlyNetMan : zr.annual.monthlyAdjMan;
    const greenMonths = isAll ? an.campusMonthlyGreenMan : null;
    const barColor = isAll ? '#22d3ee' : zr.color;

    const titleEl = document.getElementById('annualChartTitle');
    const sumEl = document.getElementById('annualChartSummary');

    if (isAll) {
      titleEl.textContent = '📅 全校全年 1～12 月外購電量與綠電對比（萬度/月）';
      sumEl.textContent = `全年外購 ${(an.annualNetManTotal / 10000).toFixed(2)} 億度 · 綠電自給 ${an.annualGreenManTotal.toLocaleString()} 萬度`;
    } else {
      titleEl.textContent = `📅 ${zr.name} 全年 1～12 月用電量變化（萬度/月）`;
      sumEl.textContent = `全年 ${zr.annual.yearAdjManKwh.toLocaleString()} 萬度（省 ${Math.max(0, zr.annual.yearSavedManKwh)} 萬度/年）`;
    }

    const padL = 52;
    const padR = 14;
    const padT = 18;
    const padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const rawMax = Math.max(...baseMonths, ...adjMonths, 10) * 1.15;
    const stepUnit = rawMax > 800 ? 500 : (rawMax > 200 ? 100 : 25);
    const yMax = Math.ceil(rawMax / stepUnit) * stepUnit;
    const yOf = (val) => padT + plotH - (val / yMax) * plotH;

    // 網格與 Y 軸
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10.5px -apple-system, sans-serif';
    ctx.textAlign = 'right';

    for (let t = 0; t <= 4; t++) {
      const val = (yMax / 4) * t;
      const y = yOf(val);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(val)}萬`, padL - 6, y + 4);
    }

    const colW = plotW / 12;

    for (let m = 0; m < 12; m++) {
      const groupX = padL + m * colW;
      const isHovM = state.hoveredMonthIdx === m;

      // 標示 7月度夏 與 12月度冬 背景微光帶
      if (m === 6 || m === 11) {
        ctx.fillStyle = m === 6 ? 'rgba(234, 88, 12, 0.08)' : 'rgba(37, 99, 235, 0.10)';
        ctx.fillRect(groupX + 1, padT, colW - 2, plotH);
      }
      if (isHovM) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.fillRect(groupX + 1, padT, colW - 2, plotH);
      }

      const bw = Math.max(6, (colW - 10) / 2);
      const bxBase = groupX + 4;
      const bxAdj = bxBase + bw + 2;

      const hBase = (baseMonths[m] / yMax) * plotH;
      const hAdj = (adjMonths[m] / yMax) * plotH;

      // 基線柱（暗灰半透明）
      ctx.fillStyle = 'rgba(148, 163, 184, 0.36)';
      ctx.fillRect(bxBase, padT + plotH - hBase, bw, hBase);

      // 政策後柱（建築專屬主題色 / 青藍）
      ctx.fillStyle = barColor;
      ctx.fillRect(bxAdj, padT + plotH - hAdj, bw, hAdj);

      // 省電差額頂帽綠條提示
      if (baseMonths[m] > adjMonths[m] + 0.5) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.45)';
        ctx.fillRect(bxAdj, padT + plotH - hBase, bw, hBase - hAdj);
      }

      ctx.fillStyle = isHovM ? '#facc15' : '#94a3b8';
      ctx.font = isHovM ? '700 10.5px sans-serif' : '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(an.months[m], groupX + colW / 2, padT + plotH + 17);
    }

    // 全校視角疊加「1–12月校內光伏＋沼氣綠電自給金色曲線」
    if (isAll && greenMonths && Math.max(...greenMonths) > 1) {
      ctx.beginPath();
      greenMonths.forEach((v, m) => {
        const cx = padL + m * colW + colW / 2;
        const cy = yOf(v);
        if (m === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      greenMonths.forEach((v, m) => {
        const cx = padL + m * colW + colW / 2;
        ctx.beginPath();
        ctx.arc(cx, yOf(v), 3, 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();
      });
    }
  }

  function renderMetricsAndCarbon(sim) {
    const k = sim.kpis;
    const an = sim.annual;

    document.getElementById('kpiTotalKwh').innerHTML = `${(an.annualNetManTotal / 10000).toFixed(2)}<span class="kpi-unit">億度/年 (日 ${(k.netTotalDayKwh / 10000).toFixed(1)}萬度)</span>`;
    document.getElementById('kpiTotalSub').innerHTML = `
      <span class="delta-pill ${an.annualSavedManTotal >= 0 ? 'delta-good' : 'delta-neutral'}">
        全年省 ${an.annualSavedManTotal.toLocaleString()} 萬度
      </span>
      <span>基線 ${(an.annualBaseManTotal / 10000).toFixed(2)} 億度/年 | 綠電 ${(an.annualGreenManTotal / 10000).toFixed(2)} 億度</span>
    `;

    document.getElementById('kpiPeakMw').innerHTML = `${k.netPeakMw.toFixed(2)}<span class="kpi-unit">MW (-${k.maxPeakShavedMw.toFixed(2)} MW)</span>`;
    document.getElementById('kpiPeakSub').innerHTML = `
      <span class="delta-pill delta-good">尖峰削減 ${k.peakShavedPct.toFixed(1)}%</span>
      <span>基線峰值 ${k.basePeakMw.toFixed(1)} MW | VPP可調 ${k.avgPeakWindowShavedMw.toFixed(1)} MW</span>
    `;

    document.getElementById('kpiCarbon').innerHTML = `${(an.annualTotalCarbonSavedTons / 10000).toFixed(2)}<span class="kpi-unit">萬噸/年 (日 ${k.totalFullScopeCarbonSavedTons.toFixed(1)}t)</span>`;
    const dynamicBonus = k.dynamicElecCarbonSavedTons - k.staticElecCarbonSavedTons;
    document.getElementById('kpiCarbonSub').innerHTML = `
      <span class="delta-pill delta-good">減排進度 ${k.carbonNeutralProgressPct.toFixed(1)}%</span>
      <span>日動態邊際多減 ${dynamicBonus >= 0 ? '+' : ''}${dynamicBonus.toFixed(1)}t | 落葉生物炭 ${an.annualBiocharTons}t/年</span>
    `;

    const paybackText = k.capexWan === 0
      ? '零投資'
      : (k.paybackYears > 25 ? '>25年 (過長!)' : `${k.paybackYears.toFixed(1)} 年回本`);
    const paybackCls = k.paybackYears > 8.5 ? 'delta-bad' : 'delta-good';
    document.getElementById('kpiMoney').innerHTML = `${k.annualTotalBenefitWan.toFixed(0)}<span class="kpi-unit">萬元 / 年</span>`;
    document.getElementById('kpiMoneySub').innerHTML = `
      <span class="delta-pill ${paybackCls}">${paybackText}</span>
      <span>投資 ${k.capexWan.toFixed(0)} 萬 | 響應日電網補貼 ¥${(k.vppResponseDaySubsidyYuan / 10000).toFixed(1)}萬</span>
    `;

    const scoreCls = k.comfortScore < 60 ? 'delta-bad' : 'delta-good';
    document.getElementById('kpiComfort').innerHTML = `${k.comfortScore}<span class="kpi-unit">/ 100 分</span>`;
    document.getElementById('kpiComfortSub').innerHTML = `
      <span class="delta-pill ${scoreCls}">${k.comfortScore < 60 ? '⚠️ 拉閘引發投訴' : '😊 體驗優良'}</span>
      <span>🔒 校醫院與理科實驗室 100% 不斷電</span>
    `;

    const h = state.currentHour;
    const tier = sim.seasonData.tariffTier[h];
    const price = sim.seasonData.tariff[h];
    const carbonF = sim.seasonData.marginalCarbon[h];
    const pill = document.getElementById('tariffStatusPill');
    const tierMap = {
      valley: { text: `🟢 上海低谷電價 ¥${price}/度 | 低碳因子 ${carbonF} kg/度`, bg: 'rgba(16,185,129,0.18)', col: '#6ee7b7' },
      flat: { text: `🔵 上海平段電價 ¥${price}/度 | 碳因子 ${carbonF} kg/度`, bg: 'rgba(56,189,248,0.16)', col: '#7dd3fc' },
      peak: { text: `🟠 上海高峰電價 ¥${price}/度 | 高碳因子 ${carbonF} kg/度`, bg: 'rgba(245,158,11,0.2)', col: '#fcd34d' },
      critical: { text: `🔴 上海尖峰預警 ¥${price}/度 | 火電高碳 ${carbonF} kg/度`, bg: 'rgba(239,68,68,0.24)', col: '#fca5a5' }
    };
    pill.textContent = tierMap[tier].text;
    pill.style.background = tierMap[tier].bg;
    pill.style.color = tierMap[tier].col;

    const baseC = Math.max(1, k.baseDynamicCarbonTons);
    const pc = sim.pillarCarbonTons;
    ['energy', 'building', 'transport', 'ecology'].forEach((pid) => {
      const el = document.getElementById(`pillar-carbon-${pid}`);
      if (el) el.textContent = `貢獻減碳 ${pc[pid].toFixed(1)} t/日`;
    });

    const sumParts = pc.energy + pc.building + pc.transport + pc.ecology;
    const scaleFactor = sumParts > 0 ? Math.min(100, (k.totalFullScopeCarbonSavedTons / baseC) * 100) / sumParts : 0;

    document.getElementById('wfEnergy').style.width = `${(pc.energy * scaleFactor).toFixed(1)}%`;
    document.getElementById('wfBuilding').style.width = `${(pc.building * scaleFactor).toFixed(1)}%`;
    document.getElementById('wfTransport').style.width = `${(pc.transport * scaleFactor).toFixed(1)}%`;
    document.getElementById('wfEcology').style.width = `${(pc.ecology * scaleFactor).toFixed(1)}%`;

    document.getElementById('wfSummaryText').textContent =
      `全年基線碳排 ${(an.annualBaseCarbonTons / 10000).toFixed(2)} 萬噸 ➔ 四大主體全年消減 ${(an.annualTotalCarbonSavedTons / 10000).toFixed(2)} 萬噸 CO₂（單日消減 ${k.totalFullScopeCarbonSavedTons.toFixed(1)} t）`;

    const da = sim.dormAccount;
    document.getElementById('dormSavedKwh').textContent = `${da.dormPeakSavedKwh.toLocaleString()} kWh / 日`;
    document.getElementById('dormPoolYuan').textContent = `¥ ${da.studentCarbonPoolDailyYuan.toLocaleString()} 元 / 日`;
    document.getElementById('dormRuleDesc').textContent = da.regime.ruleSummary;
    document.getElementById('dormPoolBreakdown').textContent =
      `獎池構成：宿舍尖峰VPP分紅 ¥${da.dormVppBonusYuan} + 11座校門燃油車生態調節費注入 ¥${da.gateEcoFeeDailyYuan} + 驛站快遞瓶罐回收激勵 ¥${da.recycleCoinBonusYuan}（另幫寢室直省電費 ¥${da.dormSelfBillSavedYuan}/日）`;

    document.getElementById('rewardChicken').textContent = da.chickenLegVouchers.toLocaleString();
    document.getElementById('rewardMilkTea').textContent = da.milkTeaVouchers.toLocaleString();
    document.getElementById('rewardShower').textContent = da.freeShowerCounts.toLocaleString();
  }

  function renderAll() {
    latestSimResult = window.SJTUSimulator.run(state);
    renderTimelineAndHudBar(latestSimResult);
    triggerSmoothChartRender(latestSimResult);
    renderAnnualChart(latestSimResult);
    renderMetricsAndCarbon(latestSimResult);
  }

  function bindEvents() {
    document.querySelectorAll('.season-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.season = btn.dataset.season;
        document.querySelectorAll('.season-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderAll();
      });
    });

    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
    });

    document.getElementById('hudCloseBtn').addEventListener('click', () => selectZone('ALL'));

    // HUD 迷你圖 24H / 全年1-12月 切換
    document.querySelectorAll('.hud-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.hudChartMode = btn.dataset.mode;
        document.querySelectorAll('.hud-mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if (latestSimResult) renderBuildingHudInspector(latestSimResult);
      });
    });

    const timeSlider = document.getElementById('timeSlider');
    const playBtn = document.getElementById('playBtn');

    timeSlider.addEventListener('input', (e) => setHour(Number(e.target.value)));

    playBtn.addEventListener('click', () => {
      state.playing = !state.playing;
      if (state.playing) {
        playBtn.textContent = '⏸ 暫停 24H 動態';
        state.playTimer = setInterval(() => {
          setHour((state.currentHour + 1) % 24);
        }, 900);
      } else {
        playBtn.textContent = '▶ 播放 24H 全天動態';
        clearInterval(state.playTimer);
      }
    });

    const canvas24 = document.getElementById('powerChartCanvas');
    canvas24.addEventListener('click', (e) => {
      const rect = canvas24.getBoundingClientRect();
      const padL = 56;
      const padR = 16;
      const plotW = rect.width - padL - padR;
      const relX = e.clientX - rect.left - padL;
      if (relX >= -10 && relX <= plotW + 10) {
        setHour(Math.max(0, Math.min(23, Math.round((relX / plotW) * 23))));
      }
    });

    // 全年 1-12 月柱狀圖滑鼠懸停提示當月明細
    const annualCanvas = document.getElementById('annualChartCanvas');
    const monthHint = document.getElementById('annualMonthHoverHint');
    annualCanvas.addEventListener('mousemove', (e) => {
      if (!latestSimResult) return;
      const rect = annualCanvas.getBoundingClientRect();
      const padL = 52;
      const padR = 14;
      const plotW = rect.width - padL - padR;
      const relX = e.clientX - rect.left - padL;
      if (relX >= 0 && relX <= plotW) {
        const m = Math.min(11, Math.max(0, Math.floor((relX / plotW) * 12)));
        if (state.hoveredMonthIdx !== m) {
          state.hoveredMonthIdx = m;
          renderAnnualChart(latestSimResult);
        }
        const isAll = state.selectedZoneId === 'ALL';
        const zr = isAll ? null : latestSimResult.zoneResults[state.selectedZoneId];
        const bVal = isAll ? latestSimResult.annual.campusMonthlyBaseMan[m] : zr.annual.monthlyBaseMan[m];
        const aVal = isAll ? latestSimResult.annual.campusMonthlyNetMan[m] : zr.annual.monthlyAdjMan[m];
        const saved = (bVal - aVal).toFixed(1);
        monthHint.innerHTML = `📅 <strong>${m + 1}月（${latestSimResult.annual.monthNotes[m]}）</strong>：基線 ${bVal} 萬度 ➔ 政策後 <strong>${aVal} 萬度</strong>（當月省 ${saved} 萬度）`;
      }
    });
    annualCanvas.addEventListener('mouseleave', () => {
      state.hoveredMonthIdx = null;
      if (latestSimResult) renderAnnualChart(latestSimResult);
      monthHint.textContent = '💡 光標移至右側 1～12 月柱狀圖可查看寒暑假與冬夏雙峰月度明細';
    });

    document.querySelectorAll('.regime-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dormRegime = btn.dataset.regime;
        syncControlsFromState();
        renderAll();
      });
    });

    const modal = document.getElementById('methodModal');
    document.getElementById('openMethodBtn').onclick = () => modal.classList.add('open');
    document.getElementById('closeMethodBtn').onclick = () => modal.classList.remove('open');
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.remove('open');
    });

    window.addEventListener('resize', () => {
      if (latestSimResult) {
        triggerSmoothChartRender(latestSimResult);
        renderAnnualChart(latestSimResult);
        renderBuildingHudInspector(latestSimResult);
      }
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.SJTU_DATA.pillars.forEach((p) =>
      p.policies.forEach((pol) => {
        state.policies[pol.id] = pol.optimalVal;
      })
    );
    initHourTicks();
    initPillarControls();
    initZoneSelectorPills();

    const tooltip = document.getElementById('mapTooltip');
    window.SJTUGameMap.init(document.getElementById('campusGameCanvas'), {
      onHoverZone(zoneId, evt) {
        state.hoveredZoneId = zoneId;
        if (zoneId && evt) {
          updateTooltipContent(zoneId);
          tooltip.style.display = 'block';
          positionTooltip(evt);
        } else {
          tooltip.style.display = 'none';
        }
      },
      onSelectZone(zoneId) {
        if (!zoneId || state.selectedZoneId === zoneId) {
          selectZone('ALL');
        } else {
          selectZone(zoneId);
        }
      }
    });

    bindEvents();
    syncControlsFromState();
    renderAll();
  });
})();
