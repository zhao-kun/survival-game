// ============================================================
// farming.js —— 耕种系统（F1：开垦/耕地土壤/浇水/天气）
// 数据与渲染分离：farmMap 纯数据 Map（可无头测试），渲染由 ui/world 配合
// ============================================================
import { BLOCK, WORLD } from './config.js';

// 天气确定性 hash：seed+day → 0..99（存档只存 seed，跨档不漂移；导出供测试统计）
export function weatherHash(seed, day) {
  let h = (seed ^ (day * 2654435761)) >>> 0;
  h = ((h >>> 13) ^ h) * 0x5bd1e995 >>> 0;
  h = ((h >>> 15) ^ h) >>> 0;
  return h % 100;
}

export class Farming {
  constructor(game) {
    this.game = game;
    this.farmMap = new Map();      // 'x,z' -> { moisture, fertility }（仅开垦过的地块入表=存档只存 diff）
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

  // 收获减肥力（F2 采摘调用，F1 先提供）
  drainFertility(x, z, amt = 25) {
    const f = this.farmAt(x, z);
    if (!f) return false;
    f.fertility = Math.max(0, f.fertility - amt);
    return true;
  }

  // ── 每日 roll：雨天 25%（沙漠 12.5% 区域修正预留）──
  onNewDay(day) {
    const p = this.game?.player;
    const desert = p && Math.abs(p.pos.x - WORLD.SIZE * 0.5) < 1 && p.pos.z > WORLD.SIZE * 0.62; // 粗略沙漠判定留接口，暂不启用
    void desert;
    const rained = weatherHash(this.weatherSeed, day) < 25;
    const was = this.weather;
    this.weather = rained ? 'rain' : 'clear';
    if (this.weather === 'rain' && was !== 'rain' && this.game) {
      this.game.sfx?.rain?.();
      if (!this.rainToastDone) { this.game.ui?.toast?.('🌧 下雨了！所有耕地水分自动回满', '#7ec8ff', 4); this.rainToastDone = true; }
    }
    if (this.weather === 'clear') this.rainToastDone = false;
  }

  // ── 主循环 tick：0.5s 批量（蒸发/雨天回满）──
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
  }

  // ── 存档（F1 追加字段；旧档无 farm 字段回退空表）──
  serialize() {
    return {
      farm: [...this.farmMap].map(([k, f]) => [k, +f.moisture.toFixed(1), +f.fertility.toFixed(1)]),
      weatherSeed: this.weatherSeed,
    };
  }
  apply(data) {
    if (!data) return;
    this.farmMap = new Map((data.farm ?? []).map(([k, m, f]) => [k, { moisture: m, fertility: f }]));
    if (typeof data.weatherSeed === 'number') this.weatherSeed = data.weatherSeed;
    // 恢复后按当前天重算天气
    this.lastDay = 0;
  }
}
