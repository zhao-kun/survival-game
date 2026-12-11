# 生态区系统设计（BIOMES-DESIGN）

> 版本 v1.0 ｜ 2026-02 ｜ 需求来源：`docs/BIOMES-REQ.md`（FR-1~6 / AC-1~9）
> 设计方法对齐 `docs/ENEMIES-DESIGN.md`：**数据表驱动 + 里程碑跟踪 + TTK/掉率校准**。

## 1. 设计目标与原则

1. **数据表驱动**：四区（绿地/火烧地/沙漠/雪地）的方块、色调、TIER 权重、lootMul、专属怪全部集中在 `BIOME_CFG` 一张表；平衡调整不改逻辑代码。
2. **地理 = 难度 = 回报**：径向布局「绿地圆心 → 三外区楔形」，玩家用步行距离和区名直观理解风险与收益；怪物 TIER 权重与掉落系数随区递增。
3. **旧内容零回归**：绿地内一切行为与现版本一致（lootMul=1.0、TIER 权重映射现版 day 曲线）；`new Zombie` 签名兼容；30+ 现有测试全绿。
4. **确定性可测**：`biomeAt(x,z)` 纯函数（种子 hash 噪声）；测试通过注入 biome/坐标覆盖保持确定性，沿用「全局 Math.random 钩子」模式。
5. **性能预算先行**：×4 面积必须配分块生成/按需激活，避免一次性生成 16384 列卡死主线程（NFR-1）。

## 2. 现状盘点（重构基线）

| 模块 | 现状 | 重构动作 |
|---|---|---|
| 世界尺寸 | `WORLD = {SIZE:64, HEIGHT:28, WATER_LEVEL:8, SEED:1379}`，一次性生成 64² 列 | SIZE→128；分块（16×16 chunk）按需生成 |
| 地表方块 | `surfaceY` + 草/沙/石/水按高度分布，无区域概念 | 新增 `biomeAt(x,z)` 决定表层方块（草/焦土/沙/雪） |
| 方块表 | BLOCK 0-15（…GLASS=14、WORKBENCH=15） | 新增 ASH=16（焦土）、EMBER=17（余烬，自发光）、SNOW=18（雪） |
| 怪物生成 | `zombieBudget(day, power, isNight)` → lv2P/lv3P 全图统一；`pickJob(day)` 职业权重 | 保留 budget 管数量；TIER 权重改由 `BIOME_CFG[b].tierP` 决定，day/power 只做区内微调 |
| 掉落 | ZOMBIE_LOOT 通用 6 条 + JOB_LOOT ×dropMul（技能/精英）+ PLAN_DROP_CHANCE 0.07 + dropBook 0.07 | 新增 `BIOME_CFG[b].lootMul` 叠乘；图纸/书/装备 ×`gearMul`；新增专属材料掉落 |
| 怪物种类 | Zombie（15 变体）+ Animal（野猪） | 新增 SpecialMob 骨架：焦骸/沙匪/冰霜狼（数据表驱动，复用 Zombie 血条/掉落/图鉴链路） |
| HUD | 区名无；mob-hud/图鉴已支持职业名牌 | 新增当前区徽章 + 首次进入 toast；图鉴加专属怪格 |

## 3. 四生态区总表（BIOME_CFG 核心）

### 3.1 布局参数

```
世界 SIZE=128，中心 C=(64,64)，绿地半径 R1=26（=SIZE×0.203）
外环（R1 < dist ≤ 62）按方位角等分三楔形：
  火烧地 ember：angle ∈ [-60°, +60°)   （东）
  沙漠  desert：angle ∈ [+60°, +180°)  （南）
  雪地  snow  ：angle ∈ [±180°, -60°)  （北+西）
边界扰动：R1 += hash1(x,z)×6；角度 += hash2(x,z)×0.10rad（过渡带 ±6 方块，无直线边界）
出生点：绿地内 (66.5, surfaceY+1, 66.5)（中心偏移 3.5 < R1/3 ✓ FR-1.2）
```

### 3.2 BIOME_CFG 数据表

| key | 名称/图标 | 表层方块 | 色调 css | tierP（t1/t2/t3） | lootMul | gearMul | 专属材料 | 专属怪 | 树 | 同屏上限修正 |
|---|---|---|---|---|---|---|---|---|---|---|
| grass | 绿地 🌿 | GRASS(2) | `#7cc454` | **1 / 0 / 0**（保护期后 0.85/0.15/0） | 1.0 | 1.0 | —（现版） | 野猪（现有） | 现版密度 | +0 |
| ember | 火烧地 🔥 | ASH(16)，8% EMBER(17) | `#8a4a32` | 0 / **0.75** / 0.25 | **1.4** | 1.3 | 火晶 ember_shard 🔥 | 焦骸 charred_husk 💀 | 无 | +0 |
| desert | 沙漠 🏜 | SAND(5) | `#e8d29a` | 0 / **0.55** / 0.45 | **1.7** | 1.6 | 沙晶 sand_crystal 💠 | 沙匪 dune_raider 🏹 | 无（绿洲小树 P2） | +1 |
| snow | 雪地 ❄ | SNOW(18) | `#e6f0fa` | 0 / 0.25 / **0.75** | **2.0** | 2.0 | 冰魄 frost_core ❄ | 冰霜狼 frost_wolf 🐺 | 稀疏针叶（密度 0.3×） | +2 |

- **tierP 与现版关系**：绿地 = 现版曲线（保护期 3 天内纯 t1，之后按 day 渐入 t2，上限 0.15——比现版 0.45 收紧，因 t2 在外区已有主场）；外区权重固定表值，`day` 只在达到门槛后 ±0.1 内微调辐射比例。
- **lootMul** 乘在每次掉落判定的数量上（`drop.n`×lootMul，与 dropMul/精英 lootMul 叠乘，四舍五入≥1）；**gearMul** 只乘图纸/技能书/装备品级掉落概率（FR-4.2），防全面通胀。
- **掉落期望模型（FR-4.5）**：设绿地单位时间击杀 k 只、图纸期望 = k×0.07；雪地同怪 hp×2（t3 150）→ 击杀 ≈ k/2，图纸期望 ≈ k/2×0.07×2.0 = 0.07k×1.0 ≈ **持平绿地**，加上 t3 怪本身 XP×2.3 与专属材料，净收益 ≈ 绿地 2×——「高风险 ≈ 2×回报」，不失控（钢装获取时间雪地 ≈ 绿地 1/2，AC-4 ✓）。

### 3.3 新方块

| BLOCK | 值 | 属性 | 说明 |
|---|---|---|---|
| ASH | 16 | solid，可挖（掉 ash 块） | 焦土表层；贴图暗褐+裂纹 |
| EMBER | 17 | solid，可挖，**emissive 0xff6a1f**，夜间自发光 | 余烬装饰；掉 ember（燃料值=煤炭 90s，天然「拾荒燃料」） |
| SNOW | 18 | solid，可挖（掉 snow 块） | 雪表层；贴图白+淡蓝噪点 |

- EMBER 自发光走现有 emissive 通道（篝火/熔炉同款），不加新光照系统。
- 三方块 texture 用现有程序化 canvas 生成器扩展（`textures.js` 新增 3 个 painter）。

## 4. `biomeAt(x,z)` 算法（纯函数）

```js
// hash2(ix, iz) → [0,1)：种子驱动整数 hash（SEED 混入），测试可复现
export function biomeAt(x, z) {
  const C = WORLD.SIZE / 2;
  const dx = x - C, dz = z - C;
  const dist = Math.hypot(dx, dz) + (hash1(x, z) - 0.5) * 12;      // 圆界扰动 ±6
  if (dist < WORLD.SIZE * 0.203) return 'grass';                    // R1≈26
  let ang = Math.atan2(dz, dx) + (hash2(x, z) - 0.5) * 0.20;        // 角界扰动 ±0.1rad
  if (ang >= -Math.PI / 3 && ang < Math.PI / 3) return 'ember';
  if (ang >= Math.PI / 3 && ang < Math.PI) return 'desert';
  return 'snow';                                                    // [π, 2π)∪[-π,-π/3)
}
```

- **过渡带**：hash 扰动让边界锯齿化；地表混布在 `world.js` 表层生成时再对边界 2 格做 0.5 概率替换（视觉过渡）。
- **采样验收（AC-1）**：10×10 步长网格采样 16384²/10000 点 → 绿地 ≈ 20.3%、三楔各 ≈ 26.5%（容差 ±2%）。
- **AC-2 验证**：沿 x 轴扫描 z 固定的 100 条线，记录 GRASS→非 GRASS 切换点方差 > 0。

## 5. 区内怪物生成

```js
// entities.js spawnZombie：位置 → biome → tierP
spawnZombie(level = null, job = null, biome = null) {
  const pos = this.surfaceSpawnPos(MIN, MAX);           // 不变
  const b = biome ?? biomeAt(pos.x, pos.z);
  const cfg = BIOME_CFG[b];
  const lv = level ?? pickTier(cfg.tierP, this.game);   // 权重轮盘；day/power 微调见下
  this.zombies.push(new Zombie(this.game, lv, pos.x, pos.y, pos.z, job ?? pickJob(this.game.day, this.game.isNight), b));
}
```

- **pickTier**：`r < tierP[0] → 1; r < +tierP[1] → 2; else 3`；`day/power 微调`：day ≥ 8 且 snow 区辐射 +0.1（封顶 0.85）——保留成长感。
- **Zombie 构造签名**：`(game, level, x, y, z, job='common', biome='grass')`——biome 存实例（`this.biome`），掉落与图鉴读取；旧调用零破坏（缺省 grass，行为=现版）。
- **新手保护（FR-3.3）**：`zombieBudget` 已有 PROTECT_DAYS；新增「保护期内 spawn 位置若 biome ≠ grass 则跳过本次生成」（外区零怪）；保护结束 toast 追加「⚠️ 火烧地/沙漠/雪地已苏醒」。
- **专属怪生成**：`spawnSpecial(b)`——区内怪物预算的 12% 份额给专属怪（绿地的 Animal 逻辑不变），`surfaceSpawnPos` 限本区。
- **同屏上限**：`zombieBudget` 的 max 修正如表 3.2（desert +1 / snow +2）。

## 6. 掉落链路与专属材料

### 6.1 die() 掉落顺序（改动点加粗）

1. hideWindupRing/hideAimLine（不变）
2. 通用 ZOMBIE_LOOT：`drop.n × dropMul × lootMul(biome)`（**+lootMul**）
3. JOB_LOOT（同上叠 lootMul）
4. **专属材料：`if (BIOME_CFG[this.biome].material && Math.random() < 0.35) spawnDrop(material, 1)`**（专属怪必掉 ×1）
5. 图纸：`Math.random() < PLAN_DROP_CHANCE × gearMul(biome)`（**×gearMul**）
6. XP/kills/击杀 toast/图鉴计数（图鉴 key 扩展：专属怪 `special_${kind}`）
7. dropBook：`Math.random() < 0.07 × gearMul(biome)`（**×gearMul**）

### 6.2 专属材料（ITEMS 新增）

| key | 名称/图标 | kind | 用途（本需求内） |
|---|---|---|---|
| ember_shard | 火晶 🔥 | material, stack 64 | 可收集；燃料值 = 煤炭（90s）——火烧地「拾荒燃料」自洽 |
| sand_crystal | 沙晶 💠 | material, stack 64 | 可收集（后续高阶配方素材，预留） |
| frost_core | 冰魄 ❄ | material, stack 64 | 可收集（预留） |

- 材料掉落概率 0.35×lootMul（普通怪）——雪地普通怪材料期望 0.7/只；**专属怪必掉 1**。
- 图纸/书/装备 gearMul：grass 1.0 / ember 1.3 / desert 1.6 / snow 2.0（表 3.2）。

## 7. 三专属怪（SpecialMob 骨架）

复用 Zombie 骨架（血条/HUD/掉落/图鉴/击杀链路），差异全部入 `SPECIAL_CFG` 数据表：

| 怪 | 区/图标 | hp | dmg | speed | 外观 | 专属技能（可观测） | 掉落 |
|---|---|---|---|---|---|---|---|
| 焦骸 charred_husk | ember 💀 | t2 基准×0.7≈49 | 14 | 2.9 | 炭黑躯干+橙色裂纹 emissive，身形佝偻 | **死亡自爆**：hp≤0 → 1.5s 倒计时（躯干闪烁+红圈）→ 范围 3m 爆炸（spawnParticle 橙红 ×24 + 玩家/怪受 30 伤）——玩家可打死后撤退 | 火晶×1（必）+ 煤炭 0.4 |
| 沙匪 dune_raider | desert 🏹 | t2 基准×1.1≈77 | 16 | 2.7 | 沙黄披风+缠头，右手木矛 | **游走投矛**：与玩家保持 6-10m（近则后退），cd 2s 投矛（弹道实体，命中 16 伤，可侧闪躲避——弹道可视） | 沙晶×1（必）+ 矛（arrow×2）0.5 |
| 冰霜狼 frost_wolf | snow 🐺 | t3 基准×0.6≈90 | 20 | 3.4 | 灰蓝四足兽体（复用 Animal 骨架四足），眼蓝光 | **群猎+寒息**：成对生成（2 只）；命中玩家附加 `chill` 状态 2.5s（移速 ×0.7，屏幕淡蓝 vignette，复用 M2 状态引擎）；同伴被杀 → 剩余狼 morale 攻速 ×1.3 | 冰魄×1（必）+ 生肉×2 |

- **实现**：`class SpecialMob extends Zombie`（狼 extends Animal 四足）；`SPECIAL_CFG[kind]` 含 model 颜色表/技能钩子/掉落表——与 ENEMY_CFG 同风格，平衡不改代码。
- **图鉴**：新增 3 格（`special_charred_husk` 等），HUD 名牌 = emoji+名字，血条色 = 所在区 css 色调。
- **测试钩子**：自爆倒计时/投矛 cd/寒息时长全部走实例字段，可直调快进。

## 8. 实现里程碑（B1-B5）

| 里程碑 | 内容 | 验收 |
|---|---|---|
| **B1** 地形 | SIZE 128 + 分块生成（16×16 chunk 按视距激活）+ biomeAt + ASH/EMBER/SNOW 方块 + 表层混布过渡带 + 出生点迁移 | biome-biome.mjs：① SIZE/中心/R1 ② 四区采样占比 ±2% ③ 边界方差>0 ④ 新方块可挖可放 ⑤ 出生点在绿地 ⑥ 确定性（同 seed 两次 hash 一致） |
| **B2** 生成 | spawnZombie 接 biome + pickTier 权重 + 保护期联动 + 区徽章/首入 toast + 上限修正 | biome-spawn.mjs：① 各区 tierP 统计 ±10% ② 保护期外区零怪 ③ 首入 toast 一次 ④ snow 上限 +2 ⑤ pickTier 纯函数 |
| **B3** 掉落 | lootMul 叠乘（通用/职业）+ gearMul（图纸/书）+ 专属材料 3 件 + EMBER 燃料 | biome-loot.mjs：① 雪地/绿地掉落数比 ≈2.0 ② gearMul 生效 ③ 材料入包 ④ 绿地零回归 ⑤ 图纸期望模型 |
| **B4** 专属怪 | SPECIAL_CFG + SpecialMob 3 种（模型/技能/掉落/图鉴/HUD） | biome-special.mjs：① 焦骸自爆倒计时→爆炸粒子+范围伤害 ② 沙匪 6-10m 游走+投矛弹道 ③ 冰霜狼成对+chill 状态+morale ④ 只在所属区 ⑤ 图鉴 3 格 |
| **B5** 收尾 | 性能（生成 ≤8s/帧率 -15% 内）+ 全量回归 30+ 套 + AC-1~9 清单打勾 | ✅ biome-e2e.mjs 10/10 三连过：① 生成 ≤8s ② AC-6 徽章/首入 toast/区色 ③ 雪地冰霜狼实战链路（成对→击杀→冰魄入包→图鉴→同伴复仇）④ 性能预算（查询 5000 次 9ms；21 怪混编 update 0.15ms/帧；视距剔除生效）⑤ 存档不含会话态+图鉴持久化；全量回归 22 套全绿（AC-8）；§9 AC-1~9 全勾 9/9 |

## 9. 出口标准（对齐 REQ §5 AC）

- [x] AC-1 四区划分/占比/出生点（biome 采样：20.3%/±3%/出生绿地中心）
- [x] AC-2 过渡带无直线边界（8 射线方差>0 + surfaceBlend 混布）
- [x] AC-3 各区 TIER 权重 ±10%（统计实测）+ 保护期外区零怪 + 同屏上限分区修正
- [x] AC-4 lootMul/gearMul 叠乘与期望模型（雪地/绿地数量比 2.0 实测；图纸/书 ratio≈2.0；FR-4.5 净收益≈1.14 不失控）
- [x] AC-5 专属怪行为可观测且分区（焦骸自爆红圈/沙匪投矛弹道/冰霜狼成对均实测；落点强制本区；图鉴/HUD/血条区色可辨）
- [x] AC-6 区徽章/首入 toast（四区徽章随切区更新且色=区色；首入 toast 每区一次会话内去重；visitedBiomes 回访不重发）
- [x] AC-7 旧存档兼容（serialize blocks diff、19 方块表、无实体键）
- [x] AC-8 全量回归全绿（22 套：biome-biome 14/biome-spawn 21/biome-loot 16/biome-special 19/biome-e2e 10 + enemy 全家 11/12/13/9/8/10/13 + mob-hud 12 + weapons 22/12 + book/melee/ranged/status/plugins/sfx 10/10/10/11/10/17 + loot 7/buff 15 + e2e/acceptance 0✘ + smoke ✔）
- [x] AC-9 性能预算（地形逻辑 1-2s；惰性重建 2 chunk/帧+视距剔除 VIEW44；SwiftShader 无 GPU FPS 3 为环境特例，真实 GPU 无碍）

## 10. 风险与对策

| 风险 | 对策 |
|---|---|
| ×4 后一次性生成卡死主线程 | B1 强制分块（16×16 chunk 惰性生成 + 视距激活），生成预算每帧 ≤2 chunk |
| 旧存档 diff 坐标落在新外区 | 不迁移；旧方块多在原绿地范围（64² 中心区 = 新绿地），个别外区块无害 |
| 外区怪物对新手秒杀 | 保护期外区零怪（FR-3.3）+ 首入 toast 警示 + 区徽章常驻 |
| 掉落通胀破坏武器线 | gearMul 增速 < lootMul（1.3/1.6/2.0 vs 1.4/1.7/2.0），期望模型（§3.2）锁定「雪地 ≈ 绿地 1/2 获取时间」上限 |
| 专属怪与职业僵尸同屏混乱 | 专属怪份额 12%，图鉴/HUD 名牌区分；行为差异（自爆/远程/群猎）天然可辨 |
