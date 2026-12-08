// 上海交大「能源—建築—交通—生態」四位一體 VPP 與雙碳全天物理/經濟計算引擎

window.SJTUSimulator = {
  run(state) {
    const seasonData = window.SJTU_DATA.seasons[state.season];
    const isWinter = state.season === 'winter';
    const p = state.policies;
    const regime = window.SJTU_DATA.dormRegimes[state.dormRegime];

    // 初始化每個建築群的 24h 基線與調整後功率 (kW)，以及四大主體各自的逐時減荷/移峰貢獻
    const zoneResults = {};
    const baseTotalKw = new Array(24).fill(0);
    const adjGrossLoadKw = new Array(24).fill(0); // 扣除本地光電/沼氣發電前的建築總用電負荷

    // 追蹤四大主體對碳減排（kgCO2/日）的分項貢獻（用於四大體系碳中和瀑布圖）
    let carbonSavedByPillar = {
      energy: 0,
      building: 0,
      transport: 0,
      ecology: 0
    };

    // 記錄宿舍個人碳普惠專項指標
    let dormPeakSavedKwh = 0;

    window.SJTU_DATA.zones.forEach((zone) => {
      const base = (isWinter ? zone.winterBaseKw : zone.summerBaseKw).slice();
      const adj = base.slice();
      const activeTags = [];

      for (let h = 0; h < 24; h++) {
        baseTotalKw[h] += base[h];
      }

      // ==========================================================
      // 1. 【低碳建築體系】物理模型
      // ==========================================================

      // (1a) 東上中下院 & 上中下院「課表聯動」晚自習動態併樓 (18:00 - 22:00)
      if ((zone.id === 'east_teach' || zone.id === 'west_teach') && p.class_merge > 0) {
        const ratio = p.class_merge / 100; // 0 ~ 0.8
        const factor = zone.id === 'east_teach' ? 0.52 : 0.34;
        [18, 19, 20, 21, 22].forEach((h) => {
          const cut = base[h] * ratio * factor;
          adj[h] -= cut;
          carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
        });
        activeTags.push(`⚡🌱 晚自習動態併樓 (-${Math.round(p.class_merge * 0.5)}%)`);
      }

      // (1b) 主圖/包圖/文博樓「冬夏錯峰預熱/預冷（牆體熱慣性）」(0 ~ 2.0°C)
      if (zone.id === 'library' && p.bldg_precool > 0) {
        const intensity = p.bldg_precool / 2.0; // 0 ~ 1
        if (isWinter) {
          // 冬季：12:00-15:00 午間平段+光電期預熱蓄能，18:00-21:00 尖峰降載 36%
          [12, 13, 14].forEach((h) => {
            const add = base[h] * 0.22 * intensity;
            adj[h] += add;
            carbonSavedByPillar.building -= add * seasonData.marginalCarbon[h];
          });
          [17, 18, 19, 20].forEach((h) => {
            const cut = base[h] * 0.34 * intensity;
            adj[h] -= cut;
            carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
          });
        } else {
          // 夏季：05:00-07:00 低谷清晨預冷 + 10:00-11:00 光伏期蓄冷，12:00-14:00 午尖峰與 18:00-20:00 晚高峰降載
          [5, 6, 7, 10, 11].forEach((h) => {
            const add = base[h] * 0.20 * intensity;
            adj[h] += add;
            carbonSavedByPillar.building -= add * seasonData.marginalCarbon[h];
          });
          [12, 13, 18, 19, 20].forEach((h) => {
            const cut = base[h] * 0.28 * intensity;
            adj[h] -= cut;
            carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
          });
        }
        activeTags.push(`⚡ 牆體錯峰${isWinter ? '預熱' : '預冷'} ${p.bldg_precool}°C`);
      }

      // (1c) 東西區宿舍「樓頂太陽能＋熱泵水箱午後最高溫蓄熱」
      if ((zone.id === 'east_dorm' || zone.id === 'west_dorm') && p.dorm_water > 0) {
        const ratio = p.dorm_water / 100;
        const scale = zone.id === 'west_dorm' ? 1.55 : 1.0;
        // 原本 20:00-23:00 洗澡補冷水觸發的高耗電輔熱/低效夜溫熱泵
        const nightWaterKw = isWinter ? 920 * scale : 460 * scale;
        [20, 21, 22, 23].forEach((h) => {
          const cut = nightWaterKw * ratio;
          adj[h] -= cut;
          carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
        });
        // 移至 12:00-15:00 午後最高氣溫時段蓄熱（因白晝氣溫高 COP 提升 25% + 太陽能耦合，耗電僅為夜間的 72%！）
        [12, 13, 14, 15].forEach((h) => {
          const add = nightWaterKw * 0.72 * ratio;
          adj[h] += add;
          carbonSavedByPillar.building -= add * seasonData.marginalCarbon[h];
        });
        activeTags.push(`⚡🌱 太陽能熱泵午後蓄熱 (${p.dorm_water}%)`);
      }

      // (1d) 致遠游泳館千噸池水午間蓄熱 + 氣膜館變壓 & 九大食堂冷庫錯峰蓄冷
      if (zone.id === 'sports' && p.pool_coldchain > 0) {
        const ratio = p.pool_coldchain / 100;
        // 致遠泳池 11:00-14:00 追光微升 0.6°C 蓄熱，17:00-21:00 停機保溫
        [11, 12, 13, 14].forEach((h) => {
          const add = (isWinter ? 460 : 320) * ratio;
          adj[h] += add;
          carbonSavedByPillar.building -= add * seasonData.marginalCarbon[h];
        });
        [17, 18, 19, 20].forEach((h) => {
          const cut = (isWinter ? 540 : 410) * ratio;
          adj[h] -= cut;
          carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
        });
        // 氣膜體育中心 22:00-07:00 閉館低頻維持氣壓節電
        [22, 23, 0, 1, 2, 3, 4, 5, 6, 7].forEach((h) => {
          const cut = 175 * ratio;
          adj[h] -= cut;
          carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
        });
        activeTags.push(`⚡ 致遠泳池蓄熱＋氣膜館變壓`);
      }

      if (zone.id === 'canteen' && p.pool_coldchain > 0) {
        const ratio = p.pool_coldchain / 100;
        // 九大食堂冷庫 14:00-16:00 下午平段多降 2.5°C 蓄冷，17:00-19:00 晚餐尖峰停機保溫
        [14, 15].forEach((h) => {
          const add = 440 * ratio;
          adj[h] += add;
          carbonSavedByPillar.building -= add * seasonData.marginalCarbon[h];
        });
        [17, 18, 19].forEach((h) => {
          const cut = 360 * ratio;
          adj[h] -= cut;
          carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
        });
        activeTags.push(`⚡ 後廚冷庫錯峰蓄冷`);
      }

      // (1e) 宿舍「個人碳普惠帳戶（VPP 分紅）」vs「強制拉閘限電」
      if ((zone.id === 'east_dorm' || zone.id === 'west_dorm') && regime.peakCutRatio > 0) {
        // 作用於晚間尖峰邀約窗口 18:00-21:00（夏季額外覆蓋午間 12:00-13:00）
        const targetHours = isWinter ? [18, 19, 20, 21] : [12, 13, 18, 19, 20, 21];
        targetHours.forEach((h) => {
          const cut = base[h] * regime.peakCutRatio;
          adj[h] -= cut;
          dormPeakSavedKwh += cut;
          carbonSavedByPillar.building += cut * seasonData.marginalCarbon[h];
        });
        activeTags.push(state.dormRegime === 'vpp_coin' ? '🌟 交我辦碳幣尖峰響應' : '⚠️ 強制拉閘限功率');
      }

      // ==========================================================
      // 2. 【低碳交通體系】電動車三級充換電網模型
      // ==========================================================
      if (zone.id === 'east_dorm' || zone.id === 'west_dorm') {
        const scale = zone.id === 'west_dorm' ? 1.55 : 1.0;
        // 原始傍晚下課回寢室無序插電負荷 (17:00-22:00) + 夜間浮充待機損耗
        const rawEveningCharge = { 17: 420, 18: 880, 19: 1050, 20: 940, 21: 620, 22: 320 };

        // 先計算被「午間光伏車棚」與「共享換電櫃」分流的比例，剩餘部分由「宿舍車棚凌晨低谷樁」平移
        const carportShare = (p.pv_carport / 100) * 0.45;     // 最多分流 27%
        const swapShare = (p.battery_swap / 100) * 0.45;      // 最多分流 36%
        const remainingShare = Math.max(0, 1 - carportShare - swapShare);
        const nightShiftShare = remainingShare * (p.ebike_night / 100);

        const totalMovedRatio = Math.min(0.95, carportShare + swapShare + nightShiftShare);

        if (totalMovedRatio > 0) {
          let movedEnergyKwh = 0;
          Object.entries(rawEveningCharge).forEach(([hStr, kw]) => {
            const h = Number(hStr);
            const cut = kw * scale * totalMovedRatio;
            adj[h] -= cut;
            movedEnergyKwh += cut;
            carbonSavedByPillar.transport += cut * seasonData.marginalCarbon[h];
          });

          // 消除整晚亮綠燈浮充損耗 (23:00-05:00 約省 7% 無效待機電耗)
          [23, 0, 1, 2, 3, 4].forEach((h) => {
            const floatSave = 55 * scale * totalMovedRatio;
            adj[h] -= floatSave;
            carbonSavedByPillar.transport += floatSave * seasonData.marginalCarbon[h];
          });

          // (2a) 宿舍車棚凌晨 01:00-05:00 低谷 5 折自動通電
          if (nightShiftShare > 0) {
            const nightEnergy = movedEnergyKwh * (nightShiftShare / totalMovedRatio);
            const perHourAdd = nightEnergy / 4;
            [1, 2, 3, 4].forEach((h) => {
              adj[h] += perHourAdd;
              carbonSavedByPillar.transport -= perHourAdd * seasonData.marginalCarbon[h];
            });
            activeTags.push(`⚡ 車棚凌晨低谷5折充電`);
          }

          // (2c) 共享換電儲能櫃：午間 11-14時 (60%) + 凌晨 2-4時 (40%) 吃綠電蓄電，且在 19-20時尖峰反向放電 V2G！
          if (swapShare > 0) {
            const swapEnergy = movedEnergyKwh * (swapShare / totalMovedRatio);
            [11, 12, 13].forEach((h) => {
              const add = (swapEnergy * 0.6) / 3;
              adj[h] += add;
              carbonSavedByPillar.transport -= add * seasonData.marginalCarbon[h];
            });
            [2, 3].forEach((h) => {
              const add = (swapEnergy * 0.4) / 2;
              adj[h] += add;
              carbonSavedByPillar.transport -= add * seasonData.marginalCarbon[h];
            });
            // V2G 尖峰反向放電支援校園微網 (19:00-20:00 釋放備用電池 25% 功率，凌晨補回)
            const v2gKw = 260 * scale * (p.battery_swap / 100);
            [19, 20].forEach((h) => {
              adj[h] -= v2gKw;
              carbonSavedByPillar.transport += v2gKw * seasonData.marginalCarbon[h];
            });
            [3, 4].forEach((h) => {
              adj[h] += v2gKw * 1.06;
              carbonSavedByPillar.transport -= v2gKw * 1.06 * seasonData.marginalCarbon[h];
            });
            activeTags.push(`⚡ 共享換電儲能櫃 V2G`);
          }
        }
      }

      // (2b) 東中院 & 食堂外「光伏遮陽車棚」午間追光補電負荷落點 (11:00-14:00 在教學樓與食堂區就地吸納光伏)
      if ((zone.id === 'east_teach' || zone.id === 'canteen') && p.pv_carport > 0) {
        const carportAdd = (zone.id === 'east_teach' ? 310 : 210) * (p.pv_carport / 100);
        [11, 12, 13, 14].forEach((h) => {
          adj[h] += carportAdd;
          carbonSavedByPillar.transport -= carportAdd * seasonData.marginalCarbon[h];
        });
        activeTags.push(`🌱⚡ 光伏遮陽車棚午間補電`);
      }

      // ==========================================================
      // 3. 【低碳能源體系】跨樓廢熱回收 ＋ 思源湖水源熱泵節電
      // ==========================================================

      // (3a) 圖文機房伺服器 ＋ 食堂冷庫「跨樓宇廢熱回收」
      if (p.waste_heat > 0) {
        const ratio = p.waste_heat / 100;
        if (zone.id === 'library' && isWinter) {
          // 機房 24h 廢熱直供隔壁主圖冬季供暖
          for (let h = 7; h <= 21; h++) {
            const save = 360 * ratio;
            adj[h] -= save;
            carbonSavedByPillar.energy += save * seasonData.marginalCarbon[h];
          }
          activeTags.push(`🌱 圖文機房廢熱直供主圖暖氣`);
        }
        if (zone.id === 'east_dorm') {
          // 機房餘熱預熱東區宿舍洗浴水
          for (let h = 11; h <= 22; h++) {
            const save = (isWinter ? 240 : 130) * ratio;
            adj[h] -= save;
            carbonSavedByPillar.energy += save * seasonData.marginalCarbon[h];
          }
          activeTags.push(`🌱 機房餘熱預熱宿舍洗澡水`);
        }
        if (zone.id === 'canteen') {
          // 食堂冷庫冷凝廢熱回收燒洗碗消毒熱水
          [7, 8, 11, 12, 13, 17, 18, 19].forEach((h) => {
            const save = 290 * ratio;
            adj[h] -= save;
            carbonSavedByPillar.energy += save * seasonData.marginalCarbon[h];
          });
          activeTags.push(`🌱 冷庫排熱回收燒洗碗水`);
        }
        if (zone.id === 'medical_lab') {
          // 機房液冷熱回收降低自身精密空調冷卻電耗 PUE
          for (let h = 0; h < 24; h++) {
            const save = 210 * ratio;
            adj[h] -= save;
            carbonSavedByPillar.energy += save * seasonData.marginalCarbon[h];
          }
          activeTags.push(`🔒 紅線保供 ＋ 機房餘熱外送降PUE`);
        }
      } else if (zone.id === 'medical_lab') {
        activeTags.push(`🔒 24H醫療與精密實驗紅線鎖定`);
      }

      // (3b) 思源湖/致遠湖「湖水水源熱泵」區域供冷供暖改造（比傳統空調省電 35%）
      if (p.lake_biogas > 0 && (zone.id === 'library' || zone.id === 'west_teach' || zone.id === 'canteen')) {
        const ratio = p.lake_biogas / 100;
        for (let h = 8; h <= 21; h++) {
          const save = base[h] * 0.13 * ratio;
          adj[h] -= save;
          carbonSavedByPillar.energy += save * seasonData.marginalCarbon[h];
        }
        activeTags.push(`🌱 思源湖水源熱泵高效供冷暖`);
      }

      // ==========================================================
      // 4. 【低碳生態體系】冷島降溫反哺空調 ＋ 中水省電 ＋ 暗夜護鳥路燈
      // ==========================================================

      // (4a) 四大湖系冷島效應（夏季降低校園熱島 1.5°C，天然減少建築空調電耗 7%~9%）+ 中水回用
      if (p.lake_microclimate > 0) {
        const ratio = p.lake_microclimate / 100;
        if (!isWinter && ['library', 'east_teach', 'west_teach', 'east_dorm', 'west_dorm', 'canteen'].includes(zone.id)) {
          for (let h = 10; h <= 21; h++) {
            const save = base[h] * 0.065 * ratio;
            adj[h] -= save;
            carbonSavedByPillar.ecology += save * seasonData.marginalCarbon[h];
          }
          if (zone.id === 'library' || zone.id === 'east_teach') {
            activeTags.push(`🌿 四大湖系冷島降溫省空調`);
          }
        }
        if (zone.id === 'ecology') {
          // 生態潛流濕地自然重力過濾替代高耗能曝氣水處理
          for (let h = 0; h < 24; h++) {
            const save = 45 * ratio;
            adj[h] -= save;
            carbonSavedByPillar.ecology += save * seasonData.marginalCarbon[h];
          }
          activeTags.push(`🌿 海綿中水濕地節水省電`);
        }
      }

      // (4b) 思源湖天鵝與五大園林「暗夜護鳥離網光伏感應路燈」
      if (zone.id === 'ecology' && p.dark_sky_recycle > 0) {
        const ratio = p.dark_sky_recycle / 100;
        [17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6].forEach((h) => {
          // 後半夜 00-05 點改 20% 暖光護鳥 + 離網光伏供電，砍掉 82% 外購路燈電耗
          const factor = (h >= 0 && h <= 5) ? 0.68 : 0.48;
          const save = base[h] * factor * ratio;
          adj[h] -= save;
          carbonSavedByPillar.ecology += save * seasonData.marginalCarbon[h];
        });
        activeTags.push(`🦢 暗夜護鳥20%微光光伏路燈`);
      }

      // 保底防止單區功率低於合理安全下限
      for (let h = 0; h < 24; h++) {
        adj[h] = Math.max(Math.round(base[h] * 0.18), Math.round(adj[h]));
        adjGrossLoadKw[h] += adj[h];
      }

      const baseDayKwh = base.reduce((a, b) => a + b, 0);
      const adjDayKwh = adj.reduce((a, b) => a + b, 0);

      zoneResults[zone.id] = {
        ...zone,
        baseKw: base,
        adjKw: adj,
        baseDayKwh,
        adjDayKwh,
        diffDayKwh: adjDayKwh - baseDayKwh,
        activeTags
      };
    });

    // ==========================================================
    // 5. 校內本地綠電供給（屋頂光電 + 九大食堂廚餘沼氣熱電聯產）與重資產鋰電池對照
    // ==========================================================
    const pvKw = new Array(24).fill(0);
    const biogasKw = new Array(24).fill(0);
    const batteryFlowKw = new Array(24).fill(0); // 正為放電減網荷，負為充電增網荷
    const netGridKw = new Array(24).fill(0);

    for (let h = 0; h < 24; h++) {
      pvKw[h] = Math.round(seasonData.pvProfileMaxKw[h] * (p.rooftop_pv / 100));
      // 九大食堂每日十餘噸廚餘厭氧產沼氣微燃機穩定出力（約 550 kW 熱電聯產底座）
      biogasKw[h] = Math.round(((h >= 6 && h <= 22) ? 620 : 380) * (p.lake_biogas / 100));

      carbonSavedByPillar.energy += (pvKw[h] + biogasKw[h]) * seasonData.marginalCarbon[h];

      // 自建大型鋰電池對照組 (p.li_battery MWh)：凌晨 01-05 充電，尖峰 18-21 (夏含 12-13) 放電
      if (p.li_battery > 0) {
        const capKwh = p.li_battery * 1000 * 0.9; // 可用深度 90%
        if (h >= 1 && h <= 4) {
          batteryFlowKw[h] = -Math.round((capKwh / 4) * 1.08); // 充電損耗 8%
        } else if (isWinter && (h >= 18 && h <= 20)) {
          batteryFlowKw[h] = Math.round(capKwh / 3);
        } else if (!isWinter && [12, 13, 19, 20].includes(h)) {
          batteryFlowKw[h] = Math.round(capKwh / 4);
        }
        carbonSavedByPillar.energy += batteryFlowKw[h] * seasonData.marginalCarbon[h];
      }

      netGridKw[h] = Math.max(0, Math.round(adjGrossLoadKw[h] - pvKw[h] - biogasKw[h] - batteryFlowKw[h]));
    }

    // 將本地光電與沼氣按屋頂/食堂歸屬回饋展示在單區視圖參考中
    const baseTotalDayKwh = baseTotalKw.reduce((a, b) => a + b, 0);
    const netTotalDayKwh = netGridKw.reduce((a, b) => a + b, 0);
    const greenGenDayKwh = pvKw.reduce((a, b) => a + b, 0) + biogasKw.reduce((a, b) => a + b, 0);

    // ==========================================================
    // 6. 尖峰削峰容量 (VPP MW)、電費與上海 VPP 補貼、全口徑碳帳本、師生體驗與 ROI
    // ==========================================================
    const basePeakKw = Math.max(...baseTotalKw);
    const netPeakKw = Math.max(...netGridKw);
    const peakWindowShavedKwList = seasonData.peakHours.map((h) => Math.max(0, baseTotalKw[h] - netGridKw[h]));
    const avgPeakWindowShavedKw = peakWindowShavedKwList.reduce((a, b) => a + b, 0) / seasonData.peakHours.length;
    const maxPeakShavedKw = Math.max(0, basePeakKw - netPeakKw);

    // 電費計算
    let baseBillYuan = 0;
    let netBillYuan = 0;
    let baseDynamicCarbonKg = 0;
    let netDynamicCarbonKg = 0;

    for (let h = 0; h < 24; h++) {
      baseBillYuan += baseTotalKw[h] * seasonData.tariff[h];
      netBillYuan += netGridKw[h] * seasonData.tariff[h];
      baseDynamicCarbonKg += baseTotalKw[h] * seasonData.marginalCarbon[h];
      netDynamicCarbonKg += netGridKw[h] * seasonData.marginalCarbon[h];
    }

    const dailyBillSavedYuan = baseBillYuan - netBillYuan;

    // 上海 VPP 補貼收益：尖峰窗口削峰響應激勵（取穩健折算：度電響應日均攤 + 容量獎勵 50元/kW·年）
    // 年度迎峰度夏/度冬精準響應日約 45 天（每次響應補貼 3.0 元/kWh）；此處同時輸出「響應日當天補貼」與「年度總帳」
    const peakWindowSavedKwh = peakWindowShavedKwList.reduce((a, b) => a + b, 0);
    const vppResponseDaySubsidyYuan = peakWindowSavedKwh * 3.0;
    const annualCapacitySubsidyYuan = avgPeakWindowShavedKw * 50; // 50元/kW·年

    // Scope 3 與自然負碳/碳匯（生態主體非電力直接固碳/減碳項，單位 kgCO2/日）
    // 1) 秋冬滿街落葉製生物炭永久負碳（年清運乾落葉枯枝約 1,200 噸 → 熱解生物炭年固碳約 1,150 噸 CO2 ≈ 3,150 kg/日）
    const biocharDailyKg = Math.round(3150 * (p.fallen_leaves / 100));
    // 2) 五大園林（植物標本園/北鯤園等）與四大湖泊濕地自然基礎碳匯（固定約 2,650 kg/日，約佔全校基線碳排 0.8%，證明光靠種樹遠不夠！）
    const naturalSinkDailyKg = 2650;
    // 3) 驛站快遞紙箱/宿舍鋁罐塑膠瓶智慧回收（Scope 3 上游高碳工業減碳，全校約 4 萬人，滿參與日減碳約 6,400 kg/日）+ 中水省市政水廠電碳排 (1,450 kg/日)
    const recycleScope3DailyKg = Math.round(6400 * (p.dark_sky_recycle / 100)) + Math.round(1450 * (p.lake_microclimate / 100));

    carbonSavedByPillar.ecology += biocharDailyKg + recycleScope3DailyKg + naturalSinkDailyKg;

    const dynamicElecCarbonSavedKg = baseDynamicCarbonKg - netDynamicCarbonKg;
    const staticElecCarbonSavedKg = (baseTotalDayKwh - netTotalDayKwh) * seasonData.staticCarbonFactor;
    const totalFullScopeCarbonSavedKg = dynamicElecCarbonSavedKg + biocharDailyKg + recycleScope3DailyKg + naturalSinkDailyKg;
    const remainingCarbonKg = Math.max(0, baseDynamicCarbonKg - totalFullScopeCarbonSavedKg);

    // 11 座校門外部燃油車生態尾氣調節停車費（100% 注入落葉生物炭與學生個人碳帳戶獎池）
    const gateEcoFeeDailyYuan = Math.round(6800 * (p.dark_sky_recycle / 100));

    // 宿舍「交我辦·個人碳帳戶」分紅與獎勵實物折算
    // 碳幣池來源 = 宿舍自身尖峰省電獲得的上海 VPP 分紅 (2.0 元/度) + 驛站快遞瓶罐回收激勵 + 11校門燃油車生態調節費注入
    const dormVppBonusYuan = state.dormRegime === 'vpp_coin' ? Math.round(dormPeakSavedKwh * regime.subsidyPerKwh) : 0;
    const dormSelfBillSavedYuan = Math.round(dormPeakSavedKwh * 0.6); // 學生自己少交的 0.6元/度電費
    const recycleCoinBonusYuan = Math.round(2400 * (p.dark_sky_recycle / 100));
    const studentCarbonPoolDailyYuan = dormVppBonusYuan + gateEcoFeeDailyYuan + recycleCoinBonusYuan;

    // 實物獎勵折算：一～七餐加雞腿券 (8元/張)、子衿街奶茶券 (12元/張)、宿舍免費熱水洗澡次數 (2.5元/次)
    const chickenLegVouchers = Math.floor(studentCarbonPoolDailyYuan / 8);
    const milkTeaVouchers = Math.floor(studentCarbonPoolDailyYuan / 12);
    const freeShowerCounts = Math.floor((studentCarbonPoolDailyYuan + dormSelfBillSavedYuan) / 2.5);

    // 資本開支 CapEx（萬元）與靜態投資回收期（年）工程校準
    let capexWan = 0;
    capexWan += (p.class_merge > 0 ? 38 : 0) + (p.bldg_precool > 0 ? 48 : 0); // 課表/樓宇BA軟體聯動改造（極輕資產）
    capexWan += (p.dorm_water / 100) * 95;        // 現有宿舍太陽能熱泵智慧溫控升級
    capexWan += (p.pool_coldchain / 100) * 68;    // 泳池與食堂冷庫物聯網智控終端
    capexWan += (p.ebike_night / 100) * 160;      // 宿舍車棚智慧分時插座改造
    capexWan += (p.pv_carport / 100) * 420;       // 教學區/食堂光伏遮陽車棚
    capexWan += (p.battery_swap / 100) * 310;     // 校企合作共享換電櫃校園接入配套
    capexWan += (p.rooftop_pv / 100) * 4800;      // 全校 12.8MWp 大屋頂光伏 EPC（約 3.75 元/W）
    capexWan += (p.waste_heat / 100) * 460;       // 機房與冷庫熱泵餘熱回收管網
    capexWan += (p.lake_biogas / 100) * 820;      // 思源湖水源熱泵與廚餘厭氧撬裝站
    capexWan += (p.fallen_leaves / 100) * 110;    // 校園落葉生物炭熱解裝置
    capexWan += (p.lake_microclimate / 100) * 240;
    capexWan += (p.dark_sky_recycle / 100) * 165;
    capexWan += p.li_battery * 165;               // ⚠️ 重資產鋰電池儲能電站（含消防與PCS）：165 萬元 / MWh！

    // 年度綜合經濟淨收益（萬元/年）：考慮寒暑假與春秋季平段係數，折算全年約 185 個滿載尖峰等效日 + 30 個市級 VPP 精準響應日（扣除分給學生的 VPP 碳幣分紅）
    const annualBillSavedWan = (dailyBillSavedYuan * 185) / 10000;
    const netSchoolVppDayYuan = Math.max(0, vppResponseDaySubsidyYuan - dormVppBonusYuan);
    const annualVppSubsidyWan = (netSchoolVppDayYuan * 30 + annualCapacitySubsidyYuan) / 10000;
    const batteryAnnualOmDepreciationWan = p.li_battery * 10.8; // 電芯衰減折舊與消防運維成本
    const annualTotalBenefitWan = Math.max(0, annualBillSavedWan + annualVppSubsidyWan - batteryAnnualOmDepreciationWan);
    const paybackYears = capexWan === 0 ? 0 : (annualTotalBenefitWan > 0.5 ? (capexWan / annualTotalBenefitWan) : 99);

    // 師生舒適度與科研安全評分 (0 - 100)
    let comfortScore = 88 + regime.comfortDelta;
    if (p.pv_carport >= 30) comfortScore += 2;
    if (p.battery_swap >= 30) comfortScore += 2;
    if (p.ebike_night >= 50) comfortScore += 1;
    if (p.lake_microclimate >= 50) comfortScore += 1;
    if (p.class_merge > 75) comfortScore -= 2;
    comfortScore = Math.max(32, Math.min(98, Math.round(comfortScore)));

    // ==========================================================
    // 7. 全年 12 個月（1月–12月）全校與各重點建築群完整年度模擬
    // ==========================================================
    const daysArr = window.SJTU_DATA.monthDays;
    const mTypes = window.SJTU_DATA.monthSeasonType;
    // 光伏月度日照係數（春夏季高、冬季略低）
    const pvMonthFactors = [0.72, 0.78, 0.92, 1.05, 1.15, 1.08, 1.26, 1.22, 1.04, 0.96, 0.82, 0.74];
    const baseWinterPvDayKwh = window.SJTU_DATA.seasons.winter.pvProfileMaxKw.reduce((a, b) => a + b, 0) * (p.rooftop_pv / 100);
    const biogasDayKwh = biogasKw.reduce((a, b) => a + b, 0);

    const campusMonthlyBaseMan = new Array(12).fill(0);
    const campusMonthlyGrossAdjMan = new Array(12).fill(0);
    const campusMonthlyGreenMan = new Array(12).fill(0);
    const campusMonthlyNetMan = new Array(12).fill(0);

    // 為每個建築群計算 1–12 月與全年累計數據
    window.SJTU_DATA.zones.forEach((z) => {
      const zr = zoneResults[z.id];
      const wDayBase = z.winterBaseKw.reduce((a, b) => a + b, 0);
      const sDayBase = z.summerBaseKw.reduce((a, b) => a + b, 0);
      // 當前政策在該建築群產生的單日節電率與移峰率
      const daySaveRatio = Math.max(-0.08, (zr.baseDayKwh - zr.adjDayKwh) / Math.max(1, zr.baseDayKwh));
      const peakCutKw = Math.max(0, Math.max(...zr.baseKw) - Math.max(...zr.adjKw));

      const mBaseMan = [];
      const mAdjMan = [];
      let yBaseMan = 0;
      let yAdjMan = 0;

      for (let m = 0; m < 12; m++) {
        const mType = mTypes[m];
        const refDayBase = mType === 'summer' ? sDayBase : (mType === 'winter' ? wDayBase : (wDayBase * 0.52 + sDayBase * 0.36));
        // 春秋過渡季空調負荷較低，節電比例按 0.72 折算；冬夏滿額生效
        const effSaveRatio = mType === 'mild' ? daySaveRatio * 0.72 : daySaveRatio;

        const monthBaseKwh = refDayBase * z.monthlyFactors[m] * daysArr[m];
        const monthAdjKwh = monthBaseKwh * (1 - effSaveRatio);

        const bMan = monthBaseKwh / 10000;
        const aMan = monthAdjKwh / 10000;
        mBaseMan.push(Number(bMan.toFixed(2)));
        mAdjMan.push(Number(aMan.toFixed(2)));

        yBaseMan += bMan;
        yAdjMan += aMan;
        campusMonthlyBaseMan[m] += bMan;
        campusMonthlyGrossAdjMan[m] += aMan;
      }

      // 該建築群的全年減碳（含直接省電 + 削峰動態邊際碳收益）與省電費貢獻
      const ySavedMan = yBaseMan - yAdjMan;
      const shiftBonusTons = (peakCutKw * 3.2 * 220 * 0.32) / 1000; // 全年移峰邊際碳差收益
      const yCarbonSavedTons = Math.max(0, ySavedMan * 10 * 0.57 + shiftBonusTons);
      const yBillSavedWan = Math.max(0, ySavedMan * 0.82 + (peakCutKw * 3.0 * 180 * 0.75) / 10000);

      zr.annual = {
        monthlyBaseMan: mBaseMan,
        monthlyAdjMan: mAdjMan,
        yearBaseManKwh: Number(yBaseMan.toFixed(1)),
        yearAdjManKwh: Number(yAdjMan.toFixed(1)),
        yearSavedManKwh: Number(ySavedMan.toFixed(1)),
        yearPeakShavedKw: Math.round(peakCutKw),
        yearCarbonSavedTons: Math.round(yCarbonSavedTons),
        yearBillSavedWan: Number(yBillSavedWan.toFixed(1))
      };
    });

    let annualBaseManTotal = 0;
    let annualNetManTotal = 0;
    let annualGreenManTotal = 0;

    for (let m = 0; m < 12; m++) {
      const mDays = daysArr[m];
      const holidayFactor = m === 1 ? 0.55 : (m === 7 ? 0.82 : 1.0); // 寒假廚餘沼氣減少，光伏照常發電
      const mGreenMan = ((baseWinterPvDayKwh * pvMonthFactors[m] + biogasDayKwh * holidayFactor) * mDays) / 10000;
      const mNetMan = Math.max(0, campusMonthlyGrossAdjMan[m] - mGreenMan);

      campusMonthlyBaseMan[m] = Number(campusMonthlyBaseMan[m].toFixed(1));
      campusMonthlyGreenMan[m] = Number(mGreenMan.toFixed(1));
      campusMonthlyNetMan[m] = Number(mNetMan.toFixed(1));

      annualBaseManTotal += campusMonthlyBaseMan[m];
      annualGreenManTotal += campusMonthlyGreenMan[m];
      annualNetManTotal += campusMonthlyNetMan[m];
    }

    // 補充各建築群佔全校全年基線總用電百分比
    window.SJTU_DATA.zones.forEach((z) => {
      const zr = zoneResults[z.id];
      zr.annual.campusSharePct = Number(((zr.annual.yearBaseManKwh / Math.max(1, annualBaseManTotal)) * 100).toFixed(1));
    });

    // 全校全年全口徑碳帳本（噸 CO2 / 年）
    const annualBaseCarbonTons = Math.round(annualBaseManTotal * 10 * 0.585);
    const annualElecSavedTons = (annualBaseManTotal - annualNetManTotal) * 10 * 0.61 + (avgPeakWindowShavedKw * 3.2 * 210 * 0.34) / 1000;
    const annualBiocharTons = Math.round((biocharDailyKg * 365) / 1000);
    const annualNaturalSinkTons = Math.round((naturalSinkDailyKg * 365) / 1000);
    const annualRecycleTons = Math.round((recycleScope3DailyKg * 300) / 1000);
    const annualTotalCarbonSavedTons = Math.round(annualElecSavedTons + annualBiocharTons + annualNaturalSinkTons + annualRecycleTons);

    const annual = {
      months: window.SJTU_DATA.months,
      monthNotes: window.SJTU_DATA.monthNotes,
      campusMonthlyBaseMan,
      campusMonthlyNetMan,
      campusMonthlyGreenMan,
      annualBaseManTotal: Math.round(annualBaseManTotal),     // 例：~19,200 萬度 (1.92億度/年)
      annualNetManTotal: Math.round(annualNetManTotal),
      annualSavedManTotal: Math.round(annualBaseManTotal - annualNetManTotal),
      annualGreenManTotal: Math.round(annualGreenManTotal),
      annualBaseCarbonTons,
      annualTotalCarbonSavedTons,
      annualBiocharTons,
      annualRecycleTons
    };

    return {
      seasonData,
      zoneResults,
      annual,
      baseTotalKw,
      adjGrossLoadKw,
      pvKw,
      biogasKw,
      batteryFlowKw,
      netGridKw,
      kpis: {
        baseTotalDayKwh,
        netTotalDayKwh,
        greenGenDayKwh,
        energySavedPct: ((baseTotalDayKwh - netTotalDayKwh) / baseTotalDayKwh) * 100,
        basePeakMw: basePeakKw / 1000,
        netPeakMw: netPeakKw / 1000,
        maxPeakShavedMw: maxPeakShavedKw / 1000,
        avgPeakWindowShavedMw: avgPeakWindowShavedKw / 1000,
        peakShavedPct: ((basePeakKw - netPeakKw) / basePeakKw) * 100,
        baseDynamicCarbonTons: baseDynamicCarbonKg / 1000,
        dynamicElecCarbonSavedTons: dynamicElecCarbonSavedKg / 1000,
        staticElecCarbonSavedTons: staticElecCarbonSavedKg / 1000,
        biocharDailyTons: biocharDailyKg / 1000,
        naturalSinkDailyTons: naturalSinkDailyKg / 1000,
        recycleScope3DailyTons: recycleScope3DailyKg / 1000,
        totalFullScopeCarbonSavedTons: totalFullScopeCarbonSavedKg / 1000,
        remainingCarbonTons: remainingCarbonKg / 1000,
        carbonNeutralProgressPct: Math.min(100, (totalFullScopeCarbonSavedKg / baseDynamicCarbonKg) * 100),
        dailyBillSavedYuan,
        vppResponseDaySubsidyYuan,
        annualTotalBenefitWan,
        capexWan,
        paybackYears,
        comfortScore
      },
      dormAccount: {
        dormPeakSavedKwh: Math.round(dormPeakSavedKwh),
        dormVppBonusYuan,
        dormSelfBillSavedYuan,
        gateEcoFeeDailyYuan,
        recycleCoinBonusYuan,
        studentCarbonPoolDailyYuan,
        chickenLegVouchers,
        milkTeaVouchers,
        freeShowerCounts,
        regime
      },
      pillarCarbonTons: {
        energy: Math.max(0, carbonSavedByPillar.energy / 1000),
        building: Math.max(0, carbonSavedByPillar.building / 1000),
        transport: Math.max(0, carbonSavedByPillar.transport / 1000),
        ecology: Math.max(0, carbonSavedByPillar.ecology / 1000)
      }
    };
  }
};
