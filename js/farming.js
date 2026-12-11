// ============================================================
// farming.js —— 耕种系统（F1：开垦/耕地土壤/浇水/天气；F2：种子与作物）
// 数据与渲染分离：farmMap/cropMap 纯数据 Map（可无头测试），渲染仅在浏览器内激活
// ============================================================
import * as THREE from 'three';
import { BLOCK, WORLD, BIOME_CFG, biomeAt, CROPS } from './config.js';
import { spawnParticle as spawnP } from './entities.js';

// 天气确定性 hash：seed+day → 0..99（存档只存 seed，跨档不漂移；导出供测试统计）
export function weatherHash(seed, day) {
  let h = (seed ^ (day * 2654435761)) >>> 0;
  h = ((h >>> 13) ^ h) * 0x5bd1e995 >>> 0;
  h = ((h >>> 15) ^ h) >>> 0;
  return h % 100;
}

// F2 作物渲染：各阶段共享几何缓存（两片交叉面片的高度按阶段），材质每株独立（颜色/微光）
const CROP_STAGE_H = [0.14, 0.3, 0.52, 0.66];
const CROP_STAGE_COL = [0x8a6a3a, 0x7cc454, 0x6a9c3f, null];   // 第 4 阶段用 CROPS[id].color
const cropGeoCache = new Map();   // stage -> BufferGeometry（双面片合并）

function cropGeo(stage) {
  if (cropGeoCache.has(stage)) return cropGeoCache.get(stage);
  const h = CROP_STAGE_H[stage], w = 0.16 + stage * 0.13;
  const g = new THREE.BufferGeometry();
  // 两个交叉平面（各 2 三角形），X 形交叉，DoubleSide
  const pos = [
    -w / 2, 0, 0, w / 2, 0, 0, w / 2, h, 0, -w / 2, 0, 0, w / 2, h, 0, -w / 2, h, 0,   // 平面 A（XY）
    0, 0, -w / 2, 0, 0, w / 2, 0, h, w / 2, 0, 0, -w / 2, 0, h, w / 2, 0, h, -w / 2,   // 平面 B（ZY）
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  cropGeoCache.set(stage, g);
  return g;
}

export class Farming {
  constructor(game) {
    this.game = game;
    this.farmMap = new Map();      // 'x,z' -> { moisture, fertility }（仅开垦过的地块入表=存档只存 diff）
    this.cropMap = new Map();      // 'x,z' -> { id, stage(0-3), t, y }（y=耕地方块高度，渲染用；F3 种植箱为 'x,z:p' key）
    this.cropMeshes = new Map();   // key -> THREE.Group（阶段换 mesh）
    this.acc = 0;                  // 0.5s 批量 tick 累加器
    this.weather = 'clear';        // 'clear' | 'rain'
    this.weatherSeed = WORLD.SEED; // 确定性天气种子（每天 6 点 roll）
    this.lastDay = 0;
    this.rainToastDone = false;    // 每场雨只播一次雨声+提示
  }

  key(x, z) { return `${x},${z}`; }

  // 某格耕地数据（无则 null）
  farmAt(x, z) { return this.farmMap.get(this.key(x, z)) ?? null; }

  // ── 开垦（combat.js 锄头分支调用；方块替换由 combat 完成，这里建数据）──
  till(x, z) {
    const k = this.key(x, z);
    if (!this.farmMap.has(k)) this.farmMap.set(k, { moisture: 40, fertility: 100 });
    return this.farmMap.get(k);
  }

  // 浇水/施肥（amt>0 加水；fert>0 加肥）
  water(x, z, amt = 30) {
    const f = this.farmAt(x, z);
    if (!f) return false;
    f.moisture = Math.min(100, f.moisture + amt);
    return true;
  }
  fertilize(x, z, amt = 40) {
    const f = this.farmAt(x, z);
    if (!f) return false;
    f.fertility = Math.min(100, f.fertility + amt);
    return true;
  }

  // 收获减肥力（采摘 -25）
  drainFertility(x, z, amt = 25) {
    const f = this.farmAt(x, z);
    if (!f) return false;
    f.fertility = Math.max(0, f.fertility - amt);
    return true;
  }

  // ── F2 种植/移除 ──
  plant(x, y, z, cropId) {
    const k = this.key(x, z);
    if (this.cropMap.has(k)) return false;
    this.cropMap.set(k, { id: cropId, stage: 0, t: 0, y });
    this._syncCropMesh(k, this.cropMap.get(k));
    return true;
  }
  removeCrop(k) {
    if (!this.cropMap.has(k)) return false;
    this.cropMap.delete(k);
    const grp = this.cropMeshes.get(k);
    if (grp) { this.game?.scene?.remove(grp); this.cropMeshes.delete(k); }
    return true;
  }

  // ── F2 采摘/铲除（combat.updateMining 拦截调用；返回 true 表示处理了作物）──
  tryHarvest(x, z) {
    const k = this.key(x, z);
    const c = this.cropMap.get(k);
    if (!c) return false;
    const crop = CROPS[c.id];
    const g = this.game;
    const dropPos = new THREE.Vector3(x + 0.5, (c.y ?? 0) + 1.2, z + 0.5);
    if (c.stage >= 3) {
      // 成熟：产品 ×yield 逐份掉落（复用磁吸）
      for (let i = 0; i < crop.yield; i++) g.entities.spawnDrop(crop.product, 1, dropPos);
      // 种子返还双 roll：技能返还 0.01+lv×0.33 + 自然掉落 15%（独立叠加）
      const lv = g.skills?.levelOf?.('per', 'harvest') ?? 0;
      if (Math.random() < 0.01 + lv * 0.33) g.entities.spawnDrop(crop.seed, 1, dropPos);
      if (Math.random() < 0.15) g.entities.spawnDrop(crop.seed, 1, dropPos);
      this.drainFertility(x, z, 25);
      g.ui?.toast?.(`🌾 采摘${crop.name} ×${crop.yield}`, '#9dff6c');
      g.sfx?.pickup?.();
      for (let i = 0; i < 5; i++) spawnP(g, x + 0.5, (c.y ?? 0) + 1.2, z + 0.5, crop.color, 0.4);
    } else {
      // 未熟：铲除作物，返还 1 种子补偿（耕地保留）
      g.entities.spawnDrop(crop.seed, 1, dropPos);
      g.ui?.toast?.('铲除了未成熟的作物（返还 1 种子）', '#c8c8c8');
    }
    this.removeCrop(k);
    return true;
  }
  // （粒子复用 entities.spawnParticle）

  // ── 每日 roll：雨天 25%──
  onNewDay(day) {
    const rained = weatherHash(this.weatherSeed, day) < 25;
    const was = this.weather;
    this.weather = rained ? 'rain' : 'clear';
    if (this.weather === 'rain' && was !== 'rain' && this.game) {
      this.game.sfx?.rain?.();
      if (!this.rainToastDone) { this.game.ui?.toast?.('🌧 下雨了！所有耕地水分自动回满', '#7ec8ff', 4); this.rainToastDone = true; }
    }
    if (this.weather === 'clear') this.rainToastDone = false;
  }

  // ── 主循环 tick：0.5s 批量（蒸发/雨天回满 + 作物生长）──
  update(dt) {
    // 天切换检测（main.js elapsed 驱动）
    const g = this.game;
    if (g) {
      const day = Math.floor(g.elapsed / WORLD.DAY_LENGTH) + 1;
      if (day !== this.lastDay) { this.lastDay = day; this.onNewDay(day); }
    }
    this.acc += dt;
    if (this.acc < 0.5) return;
    const step = this.acc; this.acc = 0;
    // 蒸发：晴天每游戏小时 -4（1 游戏时 = DAY_LENGTH/24 秒）→ 每秒 -4/(DAY_LENGTH/24)
    const evapPerSec = 4 / (WORLD.DAY_LENGTH / 24);
    for (const f of this.farmMap.values()) {
      if (this.weather === 'rain') { f.moisture = 100; continue; }
      f.moisture = Math.max(0, f.moisture - step * evapPerSec);
    }
    // F2 作物生长（同批）：缺水暂停；低肥减速；区修正 growMul 乘在时长上（>1 更慢）
    for (const [k, c] of this.cropMap) {
      const isPlanter = k.includes(':p');
      const [cx, cz] = k.split(':p')[0].split(',').map(Number);
      const f = isPlanter ? { moisture: c.moisture ?? 0, fertility: 100 } : this.farmMap.get(k);
      if (!f || f.moisture <= 0) continue;   // 缺水暂停（不倒退不枯死）
      const speed = f.fertility < 10 ? 0.25 : f.fertility < 25 ? 0.5 : 1;
      const mul = BIOME_CFG[biomeAt(cx, cz)]?.growMul ?? 1;
      const dur = CROPS[c.id].stageDur[c.stage] * mul;
      c.t += step * speed / dur;
      if (c.t >= 1 && c.stage < 3) { c.stage++; c.t = 0; }
      this._syncCropMesh(k, c);
    }
  }

  // ── F2 作物渲染（交叉面片，阶段换形换色，成熟微光）──
  _syncCropMesh(k, c) {
    const scene = this.game?.scene;
    if (!scene) return;   // 无头测试跳过
    let grp = this.cropMeshes.get(k);
    if (grp && grp.userData.stage === c.stage && grp.userData.crop === c.id) return;
    if (grp) { scene.remove(grp); grp.children.forEach(m => m.material.dispose()); }
    const stage = c.stage;
    const col = CROP_STAGE_COL[stage] ?? CROPS[c.id].color;
    const mat = new THREE.MeshLambertMaterial({
      color: col, side: THREE.DoubleSide,
      emissive: stage >= 3 ? CROPS[c.id].color : 0x000000,
      emissiveIntensity: stage >= 3 ? 0.35 : 0,
    });
    grp = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(cropGeo(stage), mat);
      m.rotation.y = i * Math.PI / 4 + Math.PI / 8;
      grp.add(m);
    }
    const [px, pz] = k.split(':p')[0].split(',').map(Number);
    grp.position.set(px + 0.5, (c.y ?? 0) + 1, pz + 0.5);
    grp.userData.stage = stage; grp.userData.crop = c.id;
    this.cropMeshes.set(k, grp);
    scene.add(grp);
  }

  // ── 存档（farm/crop 追加字段；旧档回退空表）──
  serialize() {
    return {
      farm: [...this.farmMap].map(([k, f]) => [k, +f.moisture.toFixed(1), +f.fertility.toFixed(1)]),
      crop: [...this.cropMap].map(([k, c]) => [k, c.id, c.stage, +c.t.toFixed(2), c.y ?? 0]),
      weatherSeed: this.weatherSeed,
    };
  }
  apply(data) {
    if (!data) return;
    this.farmMap = new Map((data.farm ?? []).map(([k, m, f]) => [k, { moisture: m, fertility: f }]));
    this.cropMap = new Map((data.crop ?? []).map(([k, id, stage, t, y]) => [k, { id, stage, t, y }]));
    if (typeof data.weatherSeed === 'number') this.weatherSeed = data.weatherSeed;
    // 恢复后按当前天重算天气
    this.lastDay = 0;
  }
}
