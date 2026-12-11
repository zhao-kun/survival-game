# 耕种系统设计（FARMING-DESIGN）

> 版本 v1.0 ｜ 对应 `docs/FARMING-REQ.md` v1.0。本文回答「**怎么做**」：数据表、算法、模块改动点、开发阶段与追踪。
> 开发进度追踪在 **§8 里程碑任务清单**（checkbox 实时勾选）与 **§9 AC 验收表**。

---

## 1. 设计目标与原则
1. **闭环优先**：开垦→种植→照料→收获→种子自循环一条链全通，数值保证满技能循环率 >1（越种越多），低技能 <1（需要野外补给）。
2. **复用不重建**：设施走 stations 队列；配方走工作台+图纸；技能走 SKILL_TREE；掉落走 DropItem 磁吸；UI 走 tooltip/toast/音效既有通道。
3. **数据与渲染分离**：耕地/作物状态是纯数据 Map（可无头测试），渲染为每株轻量面片，tick 批量化。
4. **宽松生存**：缺水暂停生长不枯死、低肥减速不减产——经营失败可恢复，惩罚靠效率而非毁灭。

## 2. 现状盘点（基线）

| 模块 | 现状 | 耕种动作 |
|---|---|---|
| 工具 | 木/铁 镐斧铲锤棍刀+弓弩，**无耐久系统** | 新增 hoe 工具线**引入耐久**（仅锄头，wood 32/iron 128 次，slot.dur 字段） |
| 体力 | 无独立体力条（hunger 唯一消耗属性） | 「消耗体力」= hunger -0.5/次开垦 |
| 天气 | 无 | 新增全局 weather（clear/rain），每天 roll 降雨 |
| 方块表 | 19 种（…SNOW=18） | 新增 FARMLAND=20 / PLANTER=21 / COMPOSTER=22 / SPRINKLER=23 / BUSH=24（作物不做方块） |
| stations | campfire/furnace/workbench + FUEL + QUEUE_MAX 4 | 新增 composter（食物→肥料）与 extractor（作物→种子）两种队列设施 |
| 技能树 | SKILL_TREE 四类 17 技能（int/str/agi/per） | per 类新增 harvest（max 3） |
| 掉落 | DropItem 磁吸 + ZOMBIE_LOOT + JOB_LOOT | 僵尸掉落表加 seed_any 0.06；采摘掉落复用 spawnDrop |
| 生态区 | biomeAt 四区；雪/沙不可开垦地表 | 区修正生长速度 ×1.0-2.5；耕地仅草地/泥土/焦土 |
| 存档 | serializeGame（blocks modified diff） | 追加 farmMap/cropMap/facility/weather 字段（旧档缺省回退） |

## 3. 数据表（config.js 核心新增）

### 3.1 新方块（BLOCK 20-24）

| BLOCK | 值 | 属性 | 说明 |
|---|---|---|---|
| FARMLAND | 20 | solid，可挖（掉 dirt），交互目标 | 深褐+犁沟纹理；湿润变色由 overlay mesh 控制 |
| PLANTER | 21 | solid，可挖回收 | 种植箱：木箱+土面；内置 1 耕地槽 |
| COMPOSTER | 22 | solid，可挖回收，station | 堆肥箱：桶状；队列设施 |
| SPRINKLER | 23 | solid，可挖回收 | 洒水器：铁架+喷头（emissive 微光） |
| BUSH | 24 | solid=false，targetable，可交互 | 浆果丛：绿丛+浆果点；采集后残留空丛 60s 复生 |

### 3.2 新物品（ITEMS）

| id | 名称/图标 | kind | 说明 |
|---|---|---|---|
| wood_hoe / iron_hoe | 木锄 🔨 / 铁锄 ⛏ | tool, stack 1, **dur 32/128** | 开垦工具；工作台配方（plank2+stick2 / iron2+stick2） |
| wheat_seed / carrot_seed / berry_seed | 🌾种子/🥕种子/🫐种子 | material, stack 32 | 对耕地/种植箱右键种植 |
| wheat / carrot | 小麦 🌾 / 胡萝卜 🥕 | material / food(hunger 8,thirst 2) | 作物产品 |
| bread | 面包 🍞 | food(hunger 30,thirst 0,health 2) | 篝火配方 wheat2→bread（60s） |
| fertilizer | 肥料 💩 | material, stack 16 | 对耕地使用 fertility+40 |

### 3.3 作物表（CROPS）

| id | 种子 | 产品(采摘) | 阶段时长(种子/发芽/生长/成熟前) | 总时长 | 区修正(moisture 足) | 产品数 |
|---|---|---|---|---|---|---|
| wheat | wheat_seed | wheat ×2 | 75/75/75/75s | 300s | 雪地×1.5 沙漠×2 | 2 |
| carrot | carrot_seed | carrot ×2 | 60/60/60/60s | 240s | 雪地×1.5 沙漠×1.75 | 2 |
| berry | berry_seed | berry ×3 | 45/45/45/45s | 180s | 雪地×2 沙漠×2.5 | 3 |

- 区修正实现：`growMul = BIOME_CFG[biomeAt(x,z)].growMul ?? 1.0`（BIOME_CFG 追加字段：grass/ember 1.0、desert 1.75、snow 1.5——乘在 tick 上，>1 表示更慢）。
- 4 阶段渲染：交叉面片换色换形——种子期土点、发芽期单芽、生长期丛叶、成熟期挂果（作物色 emissive 微光）。

### 3.4 设施表

| 设施 | 配方（工作台，图纸解锁） | 行为参数 |
|---|---|---|
| planter | plank4+dirt2（plan_planter） | 内置槽 key=`x,z:p`，fertility 恒 100，moisture 独立 |
| composter | plank6（plan_composter） | 队列：1 食物→1 fertilizer，60s/份，QUEUE_MAX 4 |
| sprinkler | iron2+plank2+glass2（plan_sprinkler） | tick 5s：r4 内所有耕地 moisture=100；水量 20，玻璃杯水补 +10/杯 |
| extractor | iron3+plank4+stone2（plan_extractor） | 队列：3 同种作物产品→1 随机种子，90s/份 |

## 4. 开垦与耕地数据（F1）

- **farmMap**：`Map<key, {moisture:100, fertility:100}>`，key=`x,z`（与 blocks modified 同键序）；仅开垦过的地块入表（存档只存 diff）。
- **开垦交互**（useOrPlace 前置分支，手持 hoe 时）：
  1. raycast 命中 GRASS/DIRT/ASH → 变 FARMLAND，farmMap 建项（moisture 40 初始），hoe.dur-1，hunger-0.5，音效+粒子；
  2. 命中 FARMLAND → 不重复消耗，toast「已是耕地」；
  3. 命中 SAND/SNOW/EMBER 等硬地表 → toast「太干硬/冻土无法开垦」，不消耗；
  4. hunger<5 → toast「太饿了，没力气开垦」。
  - hoe.dur≤0 → 工具损坏（slot 清空+音效）。
- **蒸发 tick**（0.5s 批量）：晴/雨天统一处理——雨天 `moisture=100`；晴天 `moisture -= dt×4/3600×100`（≈-4/游戏时）。moisture<0 clamp 0。
- **浇水**：手持 glass_cup（有水）对耕地左键 → moisture+30、杯变空杯（复用喝水链）；肥料对耕地 → fertility+40、消耗 1。
- **耕地视觉**：FARMLAND 顶面 overlay mesh 颜色 lerp（moisture 0 干裂浅褐 ↔ 100 深润黑褐），tooltip 显示「🌱 耕地 · 💧62 · ★45」。

## 5. 天气系统（F1）

- `weather = { state:'clear'|'rain', t }`；**每天 6:00 roll**：25% 当天雨天（雨持续全天）；`day` 推进时判定（main.js 时间段钩子）。
- 雨天效果：① 全 farmMap moisture=100 ② UI 时间徽章前置 `🌧`（复用区徽章位）③ 全屏淡蓝 vignette 轻微 ④ 程序化雨声（sfx 白噪声滤波）。
- 雪地雨天=落雪（同逻辑，视觉徽章 ❄🌧）；沙漠降雨概率减半（12.5%，区域修正留接口）。
- 存档存 `weatherSeed`（day→state 的确定性 hash），避免直接存布尔造成跨档漂移。

## 6. 生长与采摘（F2）

- **cropMap**：`Map<key, {id, stage(0-3), t}>`，key=`x,z`（耕地）或 `x,z:p`（种植箱）；渲染 mesh 表 `cropMeshes: Map<key, Group>`。
- **生长 tick**（0.5s 批量，与蒸发同批）：
  ```
  moisture<=0 → 不推进（暂停，不倒退）
  fertility<10 → 速度×0.25；fertility<25 → ×0.5
  t += dt / stageDur[id][stage] × (1/growMul[biome])
  t>=1 && stage<3 → stage++, t=0
  stage==3 → 成熟（挂果 mesh，tooltip「可采摘」）
  ```
- **采摘**（左键挖成熟作物）：掉落产品 ×产品数（复用 spawnDrop 磁吸）；**种子返还独立 roll** `Math.random() < 0.01 + harvestLv×0.33` → 额外掉 1 种子；`fertility -= 25`；cropMap 删项+mesh 移除（耕地保留）。
  - harvestLv = `skills.levelOf('per','harvest')`（0-3 → 1%/34%/67%/100%）。
  - 挖未成熟作物 → 作物摧毁，返还 1 种子（补偿），耕地保留。
- **种植**：手持种子对耕地/种植箱右键 → cropMap 建项 stage 0、消耗种子、音效；同一 key 重复种植拒绝。

## 7. 进阶设施（F3/F4）

- **planter**：放置即用（无队列）；对箱右键持种子种植（内置槽 fertility 恒 100 不衰减）；浇水同耕地；可在任意固体面上放置（岩石/室内/雪地）→ **跨区种植通道**。
- **composter**：stations 扩展 type 'composter'——UI 复用站点面板（投入食物→队列 60s/份→产出 fertilizer）；接受一切 kind='food' 物品。
- **sprinkler**：放置后每 5s tick：r4 内 farmMap 与 planter 槽 moisture=100，水量-1；水量 0 停止+tooltip「需补水」；手持 glass_cup（有水）右键 +10/杯。
- **extractor**（F4）：stations type 'extractor'——3 同种产品→1 随机种子（90s/份），实现「作物→种子」保底循环。
- **BUSH**（F4）：B2 表层混布扩展——绿地/火烧地地表 1.2% 概率生成 BUSH（复用树/余烬混布通道）；左键采集 → berry ×2-3 + 30% berry_seed，变空丛（60s 后复生，复用 stations 定时器思路）。
- **僵尸掉落**（F4）：ZOMBIE_LOOT 加 `{ chance:0.06, make: 随机三种种子 ×1 }`（scav 技能加成自然生效）。

## 8. 实现里程碑（F1-F5）—— 开发阶段与追踪

> 状态：⬜ 未开始 ｜ 🔄 进行中 ｜ ✅ 完成（含测试套结果）

### F1 开垦与土地（状态 ✅ 完成——farming-land.mjs 15/15 三连过；实际 15 断言超预估 12）
- [x] F1-T1 方块 FARMLAND=20 + 纹理 painter + BLOCK_DEF（smoke 19→20 方块同步）
- [x] F1-T2 wood_hoe/iron_hoe 物品+配方+**耐久机制**（slot.dur、损坏清空、tooltip 耐久条）
- [x] F1-T3 开垦交互（useOrPlace hoe 分支：替换/拒绝/重复判定+hunger 0.5+粒子音效）
- [x] F1-T4 farmMap 数据 + 蒸发 tick（0.5s 批量）+ 湿润 overlay 变色
- [x] F1-T5 浇水交互（glass_cup→moisture+30→空杯）
- [x] F1-T6 天气系统（每天 6:00 roll 25%、雨天 moisture=100、🌧 徽章+vignette+雨声、weatherSeed 存档）
- [x] F1-T7 耕地 tooltip（💧/★ 值）
- [x] F1-T8 测试套 farming-land.mjs（预计 12 断言：开垦成功/拒绝/重复/hunger/耐久损坏/蒸发/浇水/雨天/tooltip）

### F2 种子与作物（状态 ✅ 完成——farming-crop.mjs 16/16 三连过；实际 16 断言超预估 14；⑦ 升级为四等级返还统计）
- [x] F2-T1 CROPS 表 + BIOME_CFG.growMul 区修正字段
- [x] F2-T2 种子/产品 ITEMS（3 种子+wheat/carrot/bread）+ bread 篝火配方
- [x] F2-T3 cropMap + 生长 tick（暂停/低速阈值/区修正/阶段推进）
- [x] F2-T4 作物渲染（4 阶段交叉面片+成熟微光）+ 种植交互
- [x] F2-T5 采摘（产品数+种子返还 1/34/67/100%+肥力 -25+未熟挖返还种子）
- [x] F2-T6 SKILL_TREE per_harvest(max 3)+技能面板行+存档
- [x] F2-T7 测试套 farming-crop.mjs（预计 14 断言：阶段推进/暂停/阈值/区修正/采摘产品/返还统计/肥力衰减/技能）

### F3 进阶设施（状态 ⬜）
- [ ] F3-T1 PLANTER/COMPOSTER/SPRINKLER 方块+纹理（smoke 同步 23）
- [ ] F3-T2 planter 内置槽（任意固体面放置+种植+肥力恒 100）
- [ ] F3-T3 composter 站点队列（food→fertilizer 60s，复用站点 UI）
- [ ] F3-T4 sprinkler r4 自动补水 tick+水量 20+玻璃杯 +10
- [ ] F3-T5 fertilizer 对耕地使用（+40）
- [ ] F3-T6 图纸 plan_planter/composter/sprinkler/extractor 配方+解锁链
- [ ] F3-T7 测试套 farming-station.mjs（预计 11 断言：三设施行为/水量/肥料/图纸）

### F4 种子经济与自循环（状态 ⬜）
- [ ] F4-T1 BUSH 方块生成（绿地/火烧地 1.2%）+采集（berry+30% seed）+空丛复生
- [ ] F4-T2 僵尸掉落 seed_any 0.06
- [ ] F4-T3 种子提取器（3 产品→1 随机种子，90s）
- [ ] F4-T4 采摘 15% 自然掉落（与技能返还独立叠加）
- [ ] F4-T5 平衡验证（满级循环率 1.15 期望；食物产出 vs hunger 消耗；种子获取曲线）
- [ ] F4-T6 测试套 farming-seed.mjs（预计 9 断言：BUSH 生成/采集/掉落/提取器/自然掉落/循环率）

### F5 收尾（状态 ⬜）
- [ ] F5-T1 farming-e2e.mjs 全链路（开垦→浇水→种植→催熟→采摘→返还→提取器→再种植闭环）
- [ ] F5-T2 性能（100 株作物+雨天 tick 帧开销；生成/加载 ≤8s）
- [ ] F5-T3 存档往返（farmMap/cropMap/设施/weatherSeed；旧档无字段加载不报错）
- [ ] F5-T4 全量回归（30+ 套全绿）
- [ ] F5-T5 文档收官（§9 AC 全勾 + FEATURES.md）
- [ ] F5-T6 测试套 farming-e2e.mjs（预计 10 断言）

## 9. 出口标准（对齐 REQ §5 AC）

- [x] AC-1 锄头开垦（草地/泥土/焦土→耕地；沙漠/雪地拒绝；重复不消耗；耐久+hunger）
- [ ] AC-2 湿润度/肥力（蒸发/雨天回满/浇水+30/收获-25/施肥+40/低速阈值）
- [x] AC-3 4 阶段生长（推进/暂停/仅成熟可采/区修正）
- [x] AC-4 采摘返还（0/1/2/3 级→0.16/0.49/0.82/1.15 统计实测；+15% 独立叠加）
- [ ] AC-5 进阶设施（种植箱任意面/堆肥箱转化/洒水器半径+水量/可回收）
- [ ] AC-6 种子三途径+自循环（BUSH/僵尸掉落/提取器 3:1/自然掉落）
- [ ] AC-7 存档往返+旧档兼容
- [ ] AC-8 全量回归全绿
- [ ] AC-9 性能预算（100 株+天气帧开销可控；≤8s）

## 10. 风险与对策

| 风险 | 对策 |
|---|---|
| 作物渲染量大拖慢帧率（全垦 16384 株理论极值） | 渲染仅限 VIEW44 视距内 + 每株 2 三角面片；tick 批量 0.5s；实测 100 株口径验收（AC-9） |
| 耐久系统首次引入可能波及现有武器 | 仅 hoe 带 dur 字段（其余物品 dur 缺省=∞）；序列化向后兼容（无 dur 字段旧档不炸） |
| 「腐烂食物」语义缺失（现版食物不腐坏） | 堆肥箱接受一切食物（含生肉低价值食物），语义收敛为「富余食物→肥料」，不引入食物保质期 |
| 天气与生态区雪/沙组合的视觉工作量 | 雪地雨天复用落雪 vignette+徽章，不做独立粒子系统；沙漠降雨减半仅改 roll 概率 |
| SwiftShader 3fps 环境下生长计时测试困难 | 生长为纯数据 tick（直调 update），测试不走真实时钟；阶段推进用大 dt 直调验证 |
| farmMap/cropMap 与 blocks modified 键序不一致导致存档碎片 | 统一 key=`x,z` 字符串格式；serializeGame 追加字段独立序列化（对象→数组），applySaveData 缺省回退空表 |
