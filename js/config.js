// ============================================================
// config.js —— 全局配置：世界参数 / 方块 / 物品 / 配方 / 技能树
// ============================================================
import { hash2 } from './utils.js';   // B1：biomeAt 边界扰动哈希（utils 为纯函数无反向依赖，无循环）

// ---------- 世界参数 ----------
export const WORLD = {
  SIZE: 128,         // 世界边长（方块数）——B1 生态区系统：64→128（面积×4）
  HEIGHT: 28,        // 世界高度
  CHUNK: 16,         // 渲染区块边长
  WATER_LEVEL: 8,    // 海平面
  SEED: 1391,        // 地形种子——B1 校准：绿地中心高 10、水面仅 3%（1379 中心落水 28%）
  DAY_LENGTH: 3600,  // 一天时长（秒）——设计为真实 1 小时，0=清晨
};

// ---------- 生态区（B1）----------
// 径向布局：绿地圆心（R1≈SIZE×0.203）+ 三楔形外区（东火烧/南沙漠/北西雪地），边界 hash 扰动
export const BIOME_CFG = {
  //   tierP B2 生成轮盘；maxAdd B2 同屏上限；lootMul B3 掉落数量乘数；gearMul B3 图纸/书/装备概率乘数；material B3 专属材料
  //   barColor B4：专属怪 3D 血条色（数字色值，与 css 同源）
  grass:  { name: '绿地',   icon: '🌿', css: '#7cc454', surface: 'grass',  treeMul: 1.0,  emberChance: 0,    tint: 0x7cc454, tierP: [0.85, 0.15, 0], maxAdd: 0, lootMul: 1.0, gearMul: 1.0, material: null,          barColor: 0x7cc454, growMul: 1.0,  tip: '和平的家园，适合立足发展' },
  ember:  { name: '火烧地', icon: '🔥', css: '#8a4a32', surface: 'ash',    treeMul: 0,    emberChance: 0.08, tint: 0x8a4a32, tierP: [0, 0.75, 0.25], maxAdd: 0, lootMul: 1.4, gearMul: 1.3, material: 'ember_shard', barColor: 0xd96a3a, growMul: 1.0,  tip: '疯狂怪物横行，余烬可当燃料' },
  desert: { name: '沙漠',   icon: '🏜', css: '#e8d29a', surface: 'sand',   treeMul: 0,    emberChance: 0,    tint: 0xe8d29a, tierP: [0, 0.55, 0.45], maxAdd: 1, lootMul: 1.7, gearMul: 1.6, material: 'sand_crystal', barColor: 0xd9b96a, growMul: 1.75, tip: '辐射怪物出没，同屏上限 +1' },
  snow:   { name: '雪地',   icon: '❄',  css: '#e6f0fa', surface: 'snow',   treeMul: 0.3,  emberChance: 0,    tint: 0xe6f0fa, tierP: [0, 0.25, 0.75], maxAdd: 2, lootMul: 2.0, gearMul: 2.0, material: 'frost_core',  barColor: 0x8fc8ec, growMul: 1.5,  tip: '辐射横行极危险，同屏上限 +2' },
};

// ---------- F2 耕种：作物表（stageDur 四阶段秒数；yield 采摘产品数）----------
export const CROPS = {
  wheat:  { name: '小麦',   seed: 'wheat_seed',  product: 'wheat',  yield: 2, stageDur: [75, 75, 75, 75], color: 0xd8c04a },
  carrot: { name: '胡萝卜', seed: 'carrot_seed', product: 'carrot', yield: 2, stageDur: [60, 60, 60, 60], color: 0xe8862c },
  berry:  { name: '浆果',   seed: 'berry_seed',  product: 'berry',  yield: 3, stageDur: [45, 45, 45, 45], color: 0xc4486e },
};
// 种子物品 → 作物 id（种植交互反查）
export const SEED_TO_CROP = Object.fromEntries(Object.entries(CROPS).map(([id, c]) => [c.seed, id]));
// 采摘种子返还：每株独立 roll 0.01+harvestLv×0.33；另有 15% 自然掉落独立叠加（满级期望 1.15 种/株）
export const SEED_RETURN_NATURAL = 0.15;

// B2：区内 TIER 抽取（权重轮盘）——纯函数（day 入参，测试可复现）
// 绿地：保护期 3 天内纯 t1，之后按表 0.85/0.15/0（比旧全图 0.45 收紧——t2/t3 主场在外区）；
// 外区固定表值；day ≥ 8 且 snow 区辐射比例 +0.1（封顶 0.85）保留成长感
export function pickTier(biome, day = 999) {
  let [t1, t2, t3] = BIOME_CFG[biome].tierP;
  if (biome === 'grass' && day <= ZOMBIE_CFG.PROTECT_DAYS) [t1, t2, t3] = [1, 0, 0];
  if (biome === 'snow' && day >= 8) { t2 = Math.max(0, t2 - 0.1); t3 = Math.min(0.85, t3 + 0.1); }   // 辐射比例挤占疯狂档（轮盘和不变才生效）
  const r = Math.random();
  if (r < t1) return 1;
  if (r < t1 + t2) return 2;
  return 3;
}
// biomeAt(x,z)：纯函数（种子 hash 扰动边界，无直线分界），测试可复现
// R1 = SIZE×0.254：πR1²/128² ≈ 20.3%（绿地占比，三楔各 ≈26.5%）
export function biomeAt(x, z) {
  const C = WORLD.SIZE / 2;
  const dx = x - C, dz = z - C;
  const dist = Math.hypot(dx, dz) + (hash2(x | 0, z | 0, WORLD.SEED + 401) - 0.5) * 12;   // 圆界扰动 ±6
  if (dist < WORLD.SIZE * 0.254) return 'grass';                                          // R1≈32.5
  const ang = Math.atan2(dz, dx) + (hash2(x | 0, z | 0, WORLD.SEED + 402) - 0.5) * 0.20;  // 角界扰动 ±0.1rad
  if (ang >= -Math.PI / 3 && ang < Math.PI / 3) return 'ember';                           // 东
  if (ang >= Math.PI / 3 && ang < Math.PI) return 'desert';                               // 南
  return 'snow';                                                                          // 北+西
}
// 过渡带混布：圆界 ±2 格内 50% 概率用相邻区表层替换（视觉过渡，无直线接缝）
export function surfaceBlend(x, z, biome) {
  const C = WORLD.SIZE / 2;
  const dx = x - C, dz = z - C;
  const nearCircle = Math.abs(Math.hypot(dx, dz) - WORLD.SIZE * 0.254) < 2;
  if (nearCircle && hash2(x | 0, z | 0, WORLD.SEED + 403) < 0.5) {
    return biome === 'grass' ? 'ash' : 'grass';   // 圆界两侧互混
  }
  return biome;
}

// ---------- 物理与生存参数 ----------
export const GAMEPLAY = {
  GRAVITY: 24,
  JUMP_SPEED: 8.2,
  WALK_SPEED: 4.3,
  SPRINT_MUL: 1.45,
  MOUSE_SENS: 0.0023,
  REACH: 4.5,          // 交互距离
  MELEE_REACH: 2.9,    // 近战攻击距离
  // 生存消耗按「游戏内一天」锚定（旧值按 300s/天设计，一天改为 1 小时后同比例放慢 12 倍）
  HUNGER_RATE: 0.025,  // 每秒饥饿消耗（约一天 90 点）
  THIRST_RATE: 0.028,  // 每秒口渴消耗（约一天 100 点）
  HAND_DRINK_THIRST: 25,   // 空手直接喝水恢复的口渴
  HAND_DRINK_EFFECT: 60,   // 空手喝水导致拉肚子的时长（秒）
  REGEN_RATE: 1.4,     // 满足状态每秒回血
  STARVE_DPS: 0.6,     // 饥饿为0时每秒扣血
  DEHYD_DPS: 0.9,      // 口渴为0时每秒扣血
  FALL_SAFE: 12,       // 坠落安全速度，超过则受伤
};

// ---------- 方块 ----------
export const BLOCK = {
  AIR: 0, BEDROCK: 1, GRASS: 2, DIRT: 3, STONE: 4, SAND: 5,
  LOG: 6, LEAVES: 7, PLANK: 8, IRON_ORE: 9, COAL_ORE: 10,
  WATER: 11, CAMPFIRE: 12, FURNACE: 13, GLASS: 14, WORKBENCH: 15,
  ASH: 16, EMBER: 17, SNOW: 18,   // B1 生态区方块：焦土/余烬（自发光）/雪
  FARMLAND: 20,                   // F1 耕种：耕地（锄头开垦产物，承载湿润度/肥力）
};

// hardness：徒手采集所需秒数（配合工具会加速）；needsTool：必须用对应工具
export const BLOCKS = {
  [BLOCK.AIR]:      { name: '空气',   solid: false, transparent: true },
  [BLOCK.BEDROCK]:  { name: '基岩',   color: 0x2b2b2b, texture: 'noise',  solid: true,  targetable: false, hardness: Infinity },
  [BLOCK.GRASS]:    { name: '草方块', color: 0x63a844, texture: 'grass',  solid: true,  hardness: 0.9, tool: 'shovel',   drop: 'dirt',      xp: 3 },
  [BLOCK.DIRT]:     { name: '泥土',   color: 0x8a5a33, texture: 'noise',  solid: true,  hardness: 0.8, tool: 'shovel',   drop: 'dirt',      xp: 3 },
  [BLOCK.STONE]:    { name: '石头',   color: 0x8d8d8d, texture: 'noise',  solid: true,  hardness: 4.0, tool: 'pickaxe',  needsTool: true, drop: 'stone', xp: 4 },
  [BLOCK.SAND]:     { name: '沙子',   color: 0xd8c97e, texture: 'noise',  solid: true,  hardness: 0.7, tool: 'shovel',   drop: 'sand',      xp: 3 },
  [BLOCK.LOG]:      { name: '原木',   color: 0x6e4a2a, texture: 'log',    solid: true,  hardness: 2.2, tool: 'axe',      drop: 'log',       xp: 4 },
  [BLOCK.LEAVES]:   { name: '树叶',   color: 0x3e7d2c, texture: 'leaves', solid: true,  transparent: true, hardness: 0.4, drop: null, xp: 2 }, // 树叶特殊掉落在代码中处理
  [BLOCK.PLANK]:    { name: '木板',   color: 0xa97c50, texture: 'planks', solid: true,  hardness: 1.6, tool: 'axe',      drop: 'plank',     xp: 3 },
  [BLOCK.IRON_ORE]: { name: '铁矿石', color: 0x9a8b7a, texture: 'ore_iron', solid: true, hardness: 5.0, tool: 'pickaxe', needsTool: true, drop: 'iron_ore', xp: 6 },
  [BLOCK.COAL_ORE]: { name: '煤矿石', color: 0x6f6f6f, texture: 'ore_coal', solid: true, hardness: 4.5, tool: 'pickaxe', needsTool: true, drop: 'coal',    xp: 5 },
  [BLOCK.WATER]:    { name: '水',     color: 0x3b6fc9, texture: 'water',  solid: false, transparent: true, targetable: false },
  [BLOCK.CAMPFIRE]: { name: '篝火',   color: 0xd06a2a, texture: 'campfire', solid: false, targetable: true, hardness: 0.6, drop: 'campfire', xp: 2, station: 'campfire' },
  [BLOCK.FURNACE]:  { name: '熔炉',   color: 0x6f6f6f, texture: 'furnace', solid: true,  hardness: 4.5, tool: 'pickaxe', needsTool: true, drop: 'furnace', xp: 4, station: 'furnace' },
  [BLOCK.GLASS]:    { name: '玻璃',   color: 0xbfe3ef, texture: 'glass',  solid: true,  transparent: true, hardness: 0.5, drop: 'glass', xp: 2 },
  // station: 右键打开对应容器界面（篝火/熔炉/工作台）
  [BLOCK.WORKBENCH]:{ name: '工作台', color: 0xa97c50, texture: 'workbench', solid: true, hardness: 2.5, tool: 'axe', drop: 'workbench', xp: 3, station: 'workbench' },
  // B1 生态区方块
  [BLOCK.ASH]:     { name: '焦土',   color: 0x5a3a28, texture: 'ash',   solid: true,  hardness: 0.7, tool: 'shovel', drop: 'ash',   xp: 3 },
  [BLOCK.EMBER]:   { name: '余烬',   color: 0xd96a2f, texture: 'ember', solid: true,  hardness: 0.9, tool: 'shovel', drop: 'ember', xp: 3, emissive: 0xff6a1f },
  [BLOCK.SNOW]:    { name: '雪块',   color: 0xe8f0f8, texture: 'snow',  solid: true,  hardness: 0.5, tool: 'shovel', drop: 'snow',  xp: 3 },
  [BLOCK.FARMLAND]:{ name: '耕地',   color: 0x5a3f28, texture: 'farmland', solid: true, hardness: 0.6, tool: 'shovel', drop: 'dirt', xp: 2 },  // F1：犁沟纹理；湿润变色由 farming overlay 控制
};

// ---------- 武器/工具品级 ----------
// mul: 伤害倍率   power: 采集速度倍率
export const TIER = {
  wood:  { name: '木', color: 0x9c6b3c, css: '#9c6b3c', mul: 1.0, power: 1.6 },
  iron:  { name: '铁', color: 0xc8cdd6, css: '#c8cdd6', mul: 1.6, power: 2.6 },
  steel: { name: '钢', color: 0x7e8fa0, css: '#7e8fa0', mul: 2.3, power: 4.0 },
};

// ---------- 物品 ----------
// kind: material材料 / tool工具 / melee近战 / ranged远程 / food食物 / drink饮品 / ammo弹药 / misc
// icon: 长度1 => 彩色字块；否则按 emoji 显示。color: 字块颜色与掉落物方块颜色
export const ITEMS = {
  // 材料
  log:        { name: '原木',   icon: '🪵', color: 0x6e4a2a, kind: 'material', stack: 32, block: BLOCK.LOG },
  plank:      { name: '木板',   icon: '🟫', color: 0xa97c50, kind: 'material', stack: 64, block: BLOCK.PLANK },
  stick:      { name: '木棍',   icon: '🥢', color: 0x8a6236, kind: 'material', stack: 64 },
  stone:      { name: '石头',   icon: '🪨', color: 0x8d8d8d, kind: 'material', stack: 64, block: BLOCK.STONE },
  dirt:       { name: '泥土',   icon: '🟤', color: 0x8a5a33, kind: 'material', stack: 64, block: BLOCK.DIRT },
  sand:       { name: '沙子',   icon: '🟨', color: 0xd8c97e, kind: 'material', stack: 64, block: BLOCK.SAND },
  ash:        { name: '焦土块', icon: '🟫', color: 0x5a3a28, kind: 'material', stack: 64, block: BLOCK.ASH },
  ember_shard:   { name: '火晶', icon: '🔥', color: 0xff6a1f, kind: 'material', stack: 64, desc: '火烧地专属材料：余烬结晶，可入熔炉作燃料（同煤炭）' },   // B3 生态区专属掉落
  sand_crystal:  { name: '沙晶', icon: '💠', color: 0xe8d29a, kind: 'material', stack: 64, desc: '沙漠专属材料：黄沙凝结的晶体（高阶素材预留）' },
  frost_core:    { name: '冰魄', icon: '❄', color: 0xa8d8f0, kind: 'material', stack: 64, desc: '雪地专属材料：极寒凝成的冰核（高阶素材预留）' },
  ember:      { name: '余烬块', icon: '🔥', color: 0xd96a2f, kind: 'material', stack: 64, block: BLOCK.EMBER },
  snow:       { name: '雪块',   icon: '⬜', color: 0xe8f0f8, kind: 'material', stack: 64, block: BLOCK.SNOW },
  coal:       { name: '煤炭',   icon: '⚫', color: 0x30302e, kind: 'material', stack: 64 },
  iron_ore:   { name: '铁矿石', icon: '🟠', color: 0xb08b64, kind: 'material', stack: 64 },
  iron_ingot: { name: '铁锭',   icon: '🔩', color: 0xc8cdd6, kind: 'material', stack: 64 },
  steel_ingot:{ name: '钢锭',   icon: '⚙️', color: 0x7e8fa0, kind: 'material', stack: 64 },
  glass:      { name: '玻璃',   icon: '🔷', color: 0xbfe3ef, kind: 'material', stack: 64, block: BLOCK.GLASS },
  leather:    { name: '皮革',   icon: '革', color: 0x9a5f38, kind: 'material', stack: 64 },

  // 功能方块
  campfire:   { name: '篝火',   icon: '🔥', color: 0xd06a2a, kind: 'material', stack: 8, block: BLOCK.CAMPFIRE },
  furnace:    { name: '熔炉',   icon: '🏭', color: 0x6f6f6f, kind: 'material', stack: 8, block: BLOCK.FURNACE },

  // 食物 / 饮品
  raw_meat:     { name: '生肉',   icon: '🥩', color: 0xc4545f, kind: 'food',  stack: 16, food: { hunger: 10, thirst: 0,  health: -2 } },
  cooked_meat:  { name: '烤肉',   icon: '🍗', color: 0xa5672f, kind: 'food',  stack: 16, food: { hunger: 35, thirst: 0,  health: 6 }, buffs: [{ id: 'well_fed', time: 90 }], desc: '食用获得饱食：缓慢回血 90 秒' },
  berry:        { name: '浆果',   icon: '🫐', color: 0x5a4fcf, kind: 'food',  stack: 32, food: { hunger: 5,  thirst: 3,  health: 0 } },
  hot_soup:     { name: '炖肉汤', icon: '🍲', color: 0xd88a4a, kind: 'food',  stack: 8,  food: { hunger: 30, thirst: 10, health: 8 }, buffs: [{ id: 'well_fed', time: 150, power: 1.3 }], cure: 'concussion', desc: '热汤驱寒：治脑震荡 + 长时间回血' },
  bone_soup:    { name: '骨头汤', icon: '🍜', color: 0xe8d8b0, kind: 'drink', stack: 8,  food: { hunger: 10, thirst: 25, health: 5 }, buffs: [{ id: 'tough', time: 120 }], returns: 'glass_cup', desc: '以骨补骨：受伤 -20%（喝完返杯）' },
  meat_skewer:  { name: '烤肉串', icon: '🍢', color: 0xb87a3f, kind: 'food',  stack: 8,  food: { hunger: 22, thirst: 0,  health: 4 }, buffs: [{ id: 'strong', time: 120 }], desc: '大口吃肉：近战伤害 +20%' },
  feast:        { name: '什锦大餐', icon: '🍱', color: 0xffc85a, kind: 'food',  stack: 4,  food: { hunger: 55, thirst: 10, health: 15 }, buffs: [{ id: 'well_fed', time: 240, power: 1.5 }, { id: 'energized', time: 120 }], desc: '顶级大餐：超长回血 + 移速 +15%' },
  bottle_empty: { name: '空水瓶', icon: '🍶', color: 0xbfe3ef, kind: 'misc',  stack: 8 },
  bottle_dirty: { name: '生水',   icon: '🥃', color: 0x7a6a4a, kind: 'drink', stack: 8,  food: { hunger: 0, thirst: 22, health: -2 }, effect: { id: 'diarrhea', time: 45 }, returns: 'bottle_empty' },
  bottle_clean: { name: '开水',   icon: '💧', color: 0x6fc3ff, kind: 'drink', stack: 8,  food: { hunger: 0, thirst: 45, health: 2 }, returns: 'bottle_empty' },
  glass_cup:    { name: '玻璃杯', icon: '🥛', color: 0xd8f2ff, kind: 'misc',  stack: 8, desc: '可盛水的杯子，对准水面右键接水' },
  cup_dirty:    { name: '杯装生水', icon: '🥛', color: 0x8a7a5a, kind: 'drink', stack: 8, food: { hunger: 0, thirst: 20, health: -2 }, effect: { id: 'diarrhea', time: 40 }, returns: 'glass_cup' },
  cup_clean:    { name: '杯装开水', icon: '🍵', color: 0x6fc3ff, kind: 'drink', stack: 8, food: { hunger: 0, thirst: 42, health: 2 }, returns: 'glass_cup' },

  // 弹药
  arrow: { name: '箭矢', icon: '箭', color: 0xb59a6d, kind: 'ammo', stack: 64 },
  bolt:  { name: '弩箭', icon: '弩', color: 0x8d9aa5, kind: 'ammo', stack: 64 },

  // ---------- 装备 ----------
  // kind:'equip'  equip: 部位(head/chest/legs/boots/backpack)  armor: 护甲值  pack: 背包扩容格数  sockets: 插槽数
  leather_helm: { name: '皮革帽',   icon: '🪖', color: 0x9a5f38, kind: 'equip', equip: 'head',     stack: 1, armor: 1, sockets: 1 },
  iron_helm:    { name: '铁盔',     icon: '🪖', color: 0xc8cdd6, css: '#c8cdd6', kind: 'equip', equip: 'head',     stack: 1, armor: 2, sockets: 1 },
  steel_helm:   { name: '钢盔',     icon: '🪖', color: 0x7e8fa0, css: '#7e8fa0', kind: 'equip', equip: 'head',     stack: 1, armor: 3, sockets: 2 },
  leather_vest: { name: '皮甲',     icon: '🦺', color: 0x9a5f38, kind: 'equip', equip: 'chest',    stack: 1, armor: 2, sockets: 1 },
  iron_chest:   { name: '铁甲',     icon: '🦺', color: 0xc8cdd6, css: '#c8cdd6', kind: 'equip', equip: 'chest',    stack: 1, armor: 4, sockets: 1 },
  steel_chest:  { name: '钢甲',     icon: '🦺', color: 0x7e8fa0, css: '#7e8fa0', kind: 'equip', equip: 'chest',    stack: 1, armor: 6, sockets: 2 },
  leather_pants:{ name: '皮裤',     icon: '👖', color: 0x9a5f38, kind: 'equip', equip: 'legs',     stack: 1, armor: 1, sockets: 1 },
  iron_pants:   { name: '铁护腿',   icon: '👖', color: 0xc8cdd6, css: '#c8cdd6', kind: 'equip', equip: 'legs',     stack: 1, armor: 3, sockets: 1 },
  steel_pants:  { name: '钢护腿',   icon: '👖', color: 0x7e8fa0, css: '#7e8fa0', kind: 'equip', equip: 'legs',     stack: 1, armor: 5, sockets: 2 },
  leather_boots:{ name: '皮靴',     icon: '🥾', color: 0x9a5f38, kind: 'equip', equip: 'boots',    stack: 1, armor: 1, sockets: 1 },
  iron_boots:   { name: '铁靴',     icon: '🥾', color: 0xc8cdd6, css: '#c8cdd6', kind: 'equip', equip: 'boots',    stack: 1, armor: 2, sockets: 1 },
  steel_boots:  { name: '钢靴',     icon: '🥾', color: 0x7e8fa0, css: '#7e8fa0', kind: 'equip', equip: 'boots',    stack: 1, armor: 3, sockets: 1 },
  pack_canvas:  { name: '帆布背包', icon: '🎒', color: 0x8a6236, kind: 'equip', equip: 'backpack', stack: 1, pack: 6,  sockets: 1 },
  pack_explorer:{ name: '探险背包', icon: '🎒', color: 0x4a6b3a, kind: 'equip', equip: 'backpack', stack: 1, pack: 12, sockets: 2 },

  // ---------- 插件 ----------
  // kind:'plugin'  target: weapon武器 / armor护甲 / backpack背包  effect: { k: 效果键, v: 数值 }
  mod_sharp:  { name: '锋利插件', icon: '🗡️', color: 0xc0c8d0, kind: 'plugin', target: 'weapon',   stack: 8, effect: { k: 'meleeDmg',  v: 3    }, desc: '近战伤害 +3' },
  mod_quick:  { name: '迅捷插件', icon: '⚡', color: 0xffd54a, kind: 'plugin', target: 'weapon',   stack: 8, effect: { k: 'atkSpeed',  v: 0.12 }, desc: '攻击速度 +12%' },
  mod_crit:   { name: '暴击插件', icon: '🎯', color: 0xff7b6b, kind: 'plugin', target: 'weapon',   stack: 8, effect: { k: 'crit',      v: 0.08 }, desc: '暴击几率 +8%' },
  mod_scope:  { name: '瞄准插件', icon: '🔭', color: 0x7ec8ff, kind: 'plugin', target: 'weapon',   stack: 8, effect: { k: 'rangedDmg', v: 0.20 }, desc: '远程伤害 +20%' },
  mod_armor:  { name: '强化插件', icon: '🛡️', color: 0x9dff6c, kind: 'plugin', target: 'armor',    stack: 8, effect: { k: 'armor',     v: 2    }, desc: '护甲值 +2' },
  mod_light:  { name: '轻羽插件', icon: '🪶', color: 0xbfe3ef, kind: 'plugin', target: 'armor',    stack: 8, effect: { k: 'move',      v: 0.06 }, desc: '移动速度 +6%' },
  mod_pack:   { name: '扩容插件', icon: '📦', color: 0x8a6236, kind: 'plugin', target: 'backpack', stack: 8, effect: { k: 'pack',      v: 4    }, desc: '背包格数 +4' },
  mod_scav:   { name: '掠夺插件', icon: '🍀', color: 0x5a4fcf, kind: 'plugin', target: 'backpack', stack: 8, effect: { k: 'drop',      v: 0.10 }, desc: '僵尸掉落几率 +10%' },
  // —— M7 插件 v2：特技强化（clsReq = 限定武器类别，v2 武器有 cls 字段）——
  mod_bleed:   { name: '放血插件', icon: '🩸', color: 0xd04a4a, kind: 'plugin', target: 'weapon', stack: 8, effect: { k: 'bleedMul',  v: 0.25 }, clsReq: ['knife', 'bow', 'crossbow'], desc: '流血伤害 +25%（刀/弓/弩）' },
  mod_stun:    { name: '震慑插件', icon: '💫', color: 0xb49dff, kind: 'plugin', target: 'weapon', stack: 8, effect: { k: 'stunAdd',   v: 0.10 }, clsReq: ['hammer'], desc: '锤震慢概率 +10%' },
  mod_head:    { name: '狩猎插件', icon: '🏹', color: 0xffa94d, kind: 'plugin', target: 'weapon', stack: 8, effect: { k: 'headAdd',   v: 0.06 }, desc: '头部特技/爆头判定 +6%' },
  mod_cripple: { name: '破甲插件', icon: '💥', color: 0xffd166, kind: 'plugin', target: 'weapon', stack: 8, effect: { k: 'crippleAdd', v: 0.12 }, clsReq: ['spear'], desc: '致残概率 +12%（枪）' },
  mod_aoe:     { name: '荡涤插件', icon: '🌀', color: 0x63e6be, kind: 'plugin', target: 'weapon', stack: 8, effect: { k: 'aoeAdd',    v: 0.6 }, clsReq: ['hammer'], desc: '锤扇形半径 +0.6m' },
  mod_pierce:  { name: '贯穿插件', icon: '➡️', color: 0x74c0fc, kind: 'plugin', target: 'weapon', stack: 8, effect: { k: 'pierceAdd', v: 1 }, clsReq: ['spear'], desc: '枪穿透人数 +1' },

  // —— 工作台系统：基础材料 ——
  bone:      { name: '骨头',     icon: '🦴', color: 0xe8e2d0, kind: 'material', stack: 64 },
  cloth:     { name: '布料',     icon: '🧵', color: 0xc9bfae, kind: 'material', stack: 64 },
  fiber:     { name: '植物纤维', icon: '🌿', color: 0x7ab55e, kind: 'material', stack: 64 },
  thread:    { name: '线',       icon: '🧶', color: 0xd8d3c0, kind: 'material', stack: 64 },
  glue:      { name: '胶水',     icon: '🧴', color: 0xd8b04a, kind: 'material', stack: 16 },
  iron_wire: { name: '铁线',     icon: '🔗', color: 0xc8cdd6, kind: 'material', stack: 64 },
  workbench: { name: '工作台',   icon: '🛠️', color: 0xa97c50, kind: 'material', stack: 8, block: BLOCK.WORKBENCH },

  // —— 工作台系统：高级成品 ——
  iron_sword:   { name: '铁剑', icon: '⚔️', color: 0xc8cdd6, css: '#c8cdd6', kind: 'melee', stack: 1, tier: 'iron', damage: 17.6, rate: 0.7, knock: 1.2 },
  bandage:      { name: '绷带', icon: '🩹', color: 0xf0ebe0, kind: 'medical', stack: 8, food: { hunger: 0, thirst: 0, health: 22 }, cure: 'scrape', desc: '回复 22 生命，治疗擦伤' },
  splint:       { name: '夹板', icon: '🩼', color: 0xc9a86a, kind: 'medical', stack: 4, food: { hunger: 0, thirst: 0, health: 6 }, cure: 'broken_arm', desc: '固定断手，恢复攻击能力' },
  medkit:       { name: '医疗包', icon: '🧰', color: 0xe05a5a, kind: 'medical', stack: 2, food: { hunger: 10, thirst: 0, health: 40 }, cure: 'all', desc: '回复 40 生命，治愈一切创伤与病痛' },
  leather_armor:{ name: '皮甲', icon: '🧥', color: 0x9c6b3c, css: '#9c6b3c', kind: 'equip', equip: 'chest', stack: 1, armor: 2, sockets: 1 },

  // —— 工作台系统：配方图纸（打怪掉落，右键学习后解锁对应配方）——
  plan_bow:      { name: '图纸：弓',     icon: '📜', color: 0xd8c97e, kind: 'plan', stack: 4, learn: 'bow',       desc: '学会后可在工作台制作弓' },
  plan_crossbow: { name: '图纸：弩',     icon: '📜', color: 0xd8c97e, kind: 'plan', stack: 4, learn: 'crossbow',  desc: '学会后可在工作台制作弩与弩箭' },
  plan_arrow:    { name: '图纸：箭矢',   icon: '📜', color: 0xd8c97e, kind: 'plan', stack: 4, learn: 'arrow',     desc: '学会后可在工作台批量制作箭矢' },
  plan_sword:    { name: '图纸：铁剑',   icon: '📜', color: 0xd8c97e, kind: 'plan', stack: 4, learn: 'sword',     desc: '学会后可在工作台打造铁剑' },
  plan_bandage:  { name: '图纸：绷带',   icon: '📜', color: 0xd8c97e, kind: 'plan', stack: 4, learn: 'bandage',   desc: '学会后可在工作台制作绷带' },
  plan_armor:    { name: '图纸：皮甲',   icon: '📜', color: 0xd8c97e, kind: 'plan', stack: 4, learn: 'armor',     desc: '学会后可在工作台制作皮甲' },
  plan_iron_armor: { name: '图纸：铁甲', icon: '📜', color: 0xd8c97e, kind: 'plan', stack: 4, learn: 'iron_armor', desc: '学会后可在工作台打造全套铁盔/铁甲/铁护腿/铁靴' },
};

// 插件是否能装到宿主装备/武器上
export function pluginFits(pDef, hostDef) {
  if (!pDef || pDef.kind !== 'plugin' || !hostDef) return false;
  if (pDef.target === 'weapon') {
    // M7：新插件限定武器类别（clsReq），旧通用插件任意武器
    if (!['melee', 'ranged', 'tool'].includes(hostDef.kind)) return false;
    if (pDef.clsReq) return pDef.clsReq.includes(hostDef.cls);
    return true;
  }
  if (pDef.target === 'armor')    return ['head', 'chest', 'legs', 'boots'].includes(hostDef.equip);
  if (pDef.target === 'backpack') return hostDef.equip === 'backpack';
  return false;
}

// 宿主需要的插件类型名（用于提示）
export function hostTargetName(hostDef) {
  if (!hostDef) return '?';
  if (['melee', 'ranged', 'tool'].includes(hostDef.kind)) return '武器';
  if (hostDef.equip === 'backpack') return '背包';
  if (hostDef.equip) return '护甲';
  return '?';
}

// —— 状态效果（Debuff / Buff）：喝生水等行为触发 ——
export const EFFECTS = {
  // ---- 负面（debuff）----
  diarrhea: {
    name: '拉肚子', icon: '💩', color: '#9ccc65', negative: true,
    hpDrain: 0.55,      // 每秒流失生命（× 强度）
    hungerMul: 2.0,     // 饥饿消耗加倍
    blockRegen: true,   // 无法自然回血
    desc: '持续掉血 · 饥饿消耗加倍 · 无法自然回血',
  },
  scrape: {
    name: '擦伤', icon: '🩸', color: '#e08a8a', negative: true,
    hpDrain: 0.25,
    desc: '轻微持续掉血（绷带可治）',
  },
  infection: {
    name: '感染', icon: '🦠', color: '#8fbf4d', negative: true,
    moveMul: 0.7,       // 移速乘子（fxMul 读取）
    desc: '移速降低 30%（医生感染采样）',
  },
  chill: {
    name: '寒冷', icon: '❄', color: '#a8d8f0', negative: true,
    moveMul: 0.7,       // 移速乘子（fxMul 读取）——冰霜狼寒息
    desc: '彻骨寒意，移速 -30%（2.5s）',
  },
  concussion: {
    name: '脑震荡', icon: '💫', color: '#c39bff', negative: true,
    moveMul: 0.8,       // 移速乘子（fxMul 读取）
    desc: '头昏眼花，移速 -20%（热汤可治）',
  },
  broken_arm: {
    name: '断手', icon: '🦴', color: '#d0d6de', negative: true,
    meleeMul: 0.5,      // 近战伤害乘子
    rangedMul: 0.5,     // 远程伤害乘子
    desc: '攻击伤害减半（夹板可治）',
  },
  // ---- 正面（buff，通过饮食获得）----
  well_fed: {
    name: '饱食', icon: '🍖', color: '#8fe36a',
    hpHeal: 0.6,        // 每秒恢复生命（× 强度）
    desc: '吃得很饱，缓慢回血中',
  },
  energized: {
    name: '精力充沛', icon: '⚡', color: '#ffe066',
    moveMul: 1.15,
    desc: '移速 +15%',
  },
  strong: {
    name: '强壮', icon: '💪', color: '#ff9d5c',
    meleeMul: 1.2,
    desc: '近战伤害 +20%',
  },
  tough: {
    name: '坚韧', icon: '🛡️', color: '#7ab8ff',
    dmgTaken: 0.8,      // 受伤乘子
    desc: '皮糙肉厚，受伤 -20%',
  },
};

// ---------- 近战武器（木/铁/钢 三级自动生成）----------
const WEAPONS = [
  { key: 'hammer', cn: '锤', icon: '锤', dmg: 9,  rate: 1.25, knock: 2.4 },
  { key: 'club',   cn: '棍', icon: '棍', dmg: 6,  rate: 0.85, knock: 1.6 },
  { key: 'knife',  cn: '刀', icon: '刀', dmg: 5,  rate: 0.50, knock: 0.8 },
];
for (const w of WEAPONS) {
  for (const [tier, t] of Object.entries(TIER)) {
    ITEMS[`${tier}_${w.key}`] = {
      name: t.name + w.cn, icon: w.icon, color: t.color, css: t.css,
      kind: 'melee', stack: 1, tier,
      damage: Math.round(w.dmg * t.mul * 10) / 10,
      rate: w.rate, knock: w.knock,
    };
  }
}

// ---------- 工具（镐/斧/铲 × 三级）----------
const TOOLS = [
  { key: 'pickaxe', cn: '镐', icon: '镐', tool: 'pickaxe' },
  { key: 'axe',     cn: '斧', icon: '斧', tool: 'axe' },
  { key: 'shovel',  cn: '铲', icon: '铲', tool: 'shovel' },
  { key: 'hoe',     cn: '锄', icon: '锄', tool: 'hoe' },   // F1 耕种：开垦工具（首次引入耐久）
];
const HOE_DUR = { wood: 32, iron: 128, steel: 512 };   // 仅锄头带耐久（其余工具无耐久现状不变）
for (const t0 of TOOLS) {
  for (const [tier, t] of Object.entries(TIER)) {
    ITEMS[`${tier}_${t0.key}`] = {
      name: t.name + t0.cn, icon: t0.icon, color: t.color, css: t.css,
      kind: 'tool', stack: 1, tier, tool: t0.tool,
      power: t.power, damage: 2, rate: 0.8,
      ...(t0.key === 'hoe' ? { dur: HOE_DUR[tier], desc: '对草地/泥土/焦土右键开垦耕地' } : {}),
    };
  }
}
// ---------- F2 耕种：种子与产品（耐久生成后追加）----------
ITEMS.wheat_seed  = { name: '小麦种子',   icon: '种', color: 0xd8c04a, css: '#d8c04a', kind: 'material', stack: 32, desc: '对耕地右键种植（小麦）' };
ITEMS.carrot_seed = { name: '胡萝卜种子', icon: '种', color: 0xe8862c, css: '#e8862c', kind: 'material', stack: 32, desc: '对耕地右键种植（胡萝卜）' };
ITEMS.berry_seed  = { name: '浆果种子',   icon: '种', color: 0xc4486e, css: '#c4486e', kind: 'material', stack: 32, desc: '对耕地右键种植（浆果）' };
ITEMS.wheat  = { name: '小麦',   icon: '麦', color: 0xd8c04a, css: '#d8c04a', kind: 'material', stack: 32, desc: '篝火烤成面包' };
ITEMS.carrot = { name: '胡萝卜', icon: '萝', color: 0xe8862c, css: '#e8862c', kind: 'food', stack: 32, food: { hunger: 8, thirst: 2 }, desc: '生吃充饥' };
ITEMS.berry  = { name: '浆果',   icon: '莓', color: 0xc4486e, css: '#c4486e', kind: 'food', stack: 32, food: { hunger: 4, thirst: 3 }, desc: '酸甜可口' };
ITEMS.bread  = { name: '面包',   icon: '包', color: 0xc89a5a, css: '#c89a5a', kind: 'food', stack: 16, food: { hunger: 30, health: 2 }, desc: '烤得喷香的主食' };


// ---------- 远程武器 ----------
ITEMS.bow      = { name: '弓',   icon: '🏹', color: 0x8a6236, kind: 'ranged', stack: 1, ammo: 'arrow', damage: 15, rate: 1.1 };
ITEMS.crossbow = { name: '弩',   icon: '🏹', color: 0x5c5148, kind: 'ranged', stack: 1, ammo: 'bolt',  damage: 26, rate: 1.9 };

// ---------- 配方 ----------
// station: null 手工 / 'campfire' 附近需有篝火 / 'furnace' 附近需有熔炉
// needUnlock: 需要智力技能「蓝图」解锁
export const RECIPES = [
  // 基础材料
  { out: 'plank',    n: 4, cost: { log: 1 } },
  { out: 'stick',    n: 4, cost: { plank: 2 } },
  { out: 'campfire', n: 1, cost: { log: 3, stone: 2 } },
  { out: 'furnace',  n: 1, cost: { stone: 8 } },
  // 木级工具
  { out: 'wood_pickaxe', n: 1, cost: { plank: 3, stick: 2 } },
  { out: 'wood_axe',     n: 1, cost: { plank: 3, stick: 2 } },
  { out: 'wood_shovel',  n: 1, cost: { plank: 1, stick: 2 } },
  { out: 'wood_hoe',     n: 1, cost: { plank: 2, stick: 2 } },   // F1 耕种：开垦工具
  // 木级武器
  { out: 'wood_hammer', n: 1, cost: { plank: 3, stick: 2 } },
  { out: 'wood_club',   n: 1, cost: { plank: 2, stick: 1 } },
  { out: 'wood_knife',  n: 1, cost: { plank: 2, stone: 1 } },
  // 医疗
  { out: 'splint',      n: 1, cost: { stick: 2, cloth: 2 } },   // 夹板：固定断手
  // 远程武器（弓/弩/箭矢/弩箭已迁入工作台：多样材料+图纸解锁）
  // 注：篝火/熔炉/工作台配方在 stations.js 的 STATION_RECIPES（容器化制作：原料+燃料+点火）
  { out: 'bottle_empty',n: 1, cost: { glass: 3 } },
  // 铁级武器
  { out: 'iron_hammer', n: 1, cost: { iron_ingot: 3, stick: 2 } },
  { out: 'iron_club',   n: 1, cost: { iron_ingot: 2, stick: 1 } },
  { out: 'iron_knife',  n: 1, cost: { iron_ingot: 2, stick: 1 } },
  // 铁级工具
  { out: 'iron_pickaxe', n: 1, cost: { iron_ingot: 3, stick: 2 } },
  { out: 'iron_axe',     n: 1, cost: { iron_ingot: 3, stick: 2 } },
  { out: 'iron_shovel',  n: 1, cost: { iron_ingot: 1, stick: 2 } },
  { out: 'iron_hoe',     n: 1, cost: { iron_ingot: 2, stick: 2 } },   // F1 耕种：铁锄（耐久 128）
  // 工作台系统：基础手工（线/工作台本体）
  { out: 'thread',    n: 1, cost: { fiber: 2 } },
  { out: 'workbench', n: 1, cost: { plank: 4, stone: 2, stick: 2 } },
  // 钢级（需蓝图解锁）
  { out: 'steel_hammer', n: 1, cost: { steel_ingot: 3, stick: 2 }, needUnlock: true },
  { out: 'steel_club',   n: 1, cost: { steel_ingot: 2, stick: 1 }, needUnlock: true },
  { out: 'steel_knife',  n: 1, cost: { steel_ingot: 2, stick: 1 }, needUnlock: true },
  { out: 'steel_pickaxe',n: 1, cost: { steel_ingot: 3, stick: 2 }, needUnlock: true },
  { out: 'steel_axe',    n: 1, cost: { steel_ingot: 3, stick: 2 }, needUnlock: true },
  { out: 'steel_shovel', n: 1, cost: { steel_ingot: 1, stick: 2 }, needUnlock: true },
  // 装备 - 皮革系
  { out: 'leather_helm',  n: 1, cost: { leather: 3 } },
  { out: 'leather_vest',  n: 1, cost: { leather: 5 } },
  { out: 'leather_pants', n: 1, cost: { leather: 4 } },
  { out: 'leather_boots', n: 1, cost: { leather: 2 } },
  { out: 'pack_canvas',   n: 1, cost: { leather: 4, stick: 2 } },
  // 铁甲/钢甲已迁入工作台（多样材料+图纸解锁/锻造技能）
  { out: 'pack_explorer', n: 1, cost: { leather: 6, iron_ingot: 1 } },
  // 插件（熔炉精密加工）
  { out: 'mod_sharp', n: 1, cost: { iron_ingot: 1, coal: 1 },  station: 'furnace' },
  // —— M7 插件 v2：铁锭+煤 工作台合成 ——
  { out: 'mod_bleed',   n: 1, cost: { iron_ingot: 2, coal: 1, bone: 1 }, station: 'workbench' },
  { out: 'mod_stun',    n: 1, cost: { iron_ingot: 2, coal: 1 }, station: 'workbench' },
  { out: 'mod_head',    n: 1, cost: { iron_ingot: 2, coal: 1 }, station: 'workbench' },
  { out: 'mod_cripple', n: 1, cost: { iron_ingot: 2, coal: 1, cloth: 1 }, station: 'workbench' },
  { out: 'mod_aoe',     n: 1, cost: { iron_ingot: 2, coal: 1 }, station: 'workbench' },
  { out: 'mod_pierce',  n: 1, cost: { iron_ingot: 2, coal: 1 }, station: 'workbench' },
  { out: 'mod_quick', n: 1, cost: { iron_ingot: 1, coal: 1 },  station: 'furnace' },
  { out: 'mod_light', n: 1, cost: { iron_ingot: 1, coal: 2 },  station: 'furnace' },
  { out: 'mod_armor', n: 1, cost: { iron_ingot: 2, coal: 1 },  station: 'furnace' },
  { out: 'mod_pack',  n: 1, cost: { iron_ingot: 2, coal: 1 },  station: 'furnace' },
  { out: 'mod_crit',  n: 1, cost: { steel_ingot: 1, coal: 1 }, station: 'furnace' },
  // —— M8：钢锭熔炉配方（铁锭×2 + 煤）——
  { out: 'steel_ingot', n: 1, cost: { iron_ingot: 2, coal: 1 }, station: 'furnace', time: 4 },
  { out: 'mod_scope', n: 1, cost: { steel_ingot: 1, coal: 1 }, station: 'furnace' },
  { out: 'mod_scav',  n: 1, cost: { steel_ingot: 1, coal: 2 }, station: 'furnace' },
];

// ---------- 技能树：4 大类，每类 4 个子技能 ----------
export const SKILL_TREE = [
  { id: 'int', name: '智力', icon: '🧠', color: '#7ec8ff', skills: [
    { id: 'craft',  name: '巧匠', max: 3, desc: '合成材料消耗 -7%/级' },
    { id: 'smelt',  name: '冶金', max: 3, desc: '熔炼/烹饪额外产出 +10%/级' },
    { id: 'xp',     name: '博学', max: 3, desc: '经验获取 +8%/级' },
    { id: 'unlock', name: '蓝图', max: 1, desc: '解锁钢锭与钢制武器、工具配方' },
  ]},
  { id: 'str', name: '力量', icon: '💪', color: '#ff9d5c', skills: [
    { id: 'power',  name: '巨力', max: 3, desc: '近战伤害 +20%/级' },
    { id: 'mine',   name: '勤工', max: 3, desc: '采集速度 +15%/级' },
    { id: 'health', name: '健体', max: 3, desc: '生命上限 +20/级' },
    { id: 'tough',  name: '坚韧', max: 3, desc: '受到伤害 -6%/级' },
    { id: 'pack',   name: '行囊', max: 3, desc: '背包格数 +4/级' },
  ]},
  { id: 'agi', name: '灵活', icon: '🏃', color: '#9dff6c', skills: [
    { id: 'speed',  name: '疾行', max: 3, desc: '移动速度 +8%/级' },
    { id: 'attack', name: '迅击', max: 3, desc: '攻击速度 +10%/级' },
    { id: 'jump',   name: '轻盈', max: 3, desc: '跳跃力 +6%/级，坠落伤害 -25%/级' },
    { id: 'dodge',  name: '闪避', max: 3, desc: '闪避僵尸攻击 +8%/级' },
  ]},
  { id: 'per', name: '感知', icon: '👁️', color: '#ff7ec8', skills: [
    { id: 'crit',   name: '鹰眼', max: 3, desc: '暴击几率 +6%/级（双倍伤害）' },
    { id: 'ranged', name: '神射', max: 3, desc: '远程伤害 +15%/级' },
    { id: 'sense',  name: '直觉', max: 3, desc: '危险感知范围 +4米/级' },
    { id: 'scav',   name: '拾荒', max: 3, desc: '僵尸掉落几率 +12%/级' },
    { id: 'harvest', name: '丰收', max: 3, desc: '采摘种子返还 +33%/级（1%/34%/67%/100%）' },
  ]},
];

// ---------- 僵尸 ----------
export const ZOMBIE_CFG = {
  LEVELS: [
    { hp: 40,  damage: 8,  speed: 2.2, scale: 1.00, detect: 14, xp: 25 },
    { hp: 70,  damage: 12, speed: 2.6, scale: 1.08, detect: 16, xp: 45 },
    { hp: 150, damage: 18, speed: 3.0, scale: 1.18, detect: 18, xp: 70 },   // E7 TTK 校准：钢刀 L6(dmg42) vs 辐射伐木工 202≈5刀、vs 辐射特种兵 195/25%≈7刀
  ],
  MIN_DIST: 18, MAX_DIST: 32,
  // —— 新手保护与难度曲线 ——
  PROTECT_DAYS: 3,       // 前 N 个游戏日不刷任何僵尸（安心采集/建造/合成装备）
  BASE_NIGHT: 2,         // 保护期结束后首晚的夜间上限
  RAMP_PER_DAY: 0.7,     // 每多活一天增加的上限
  NIGHT_CAP: 12,         // 夜间上限封顶
  DAY_FRACTION: 0.25,    // 白天上限 = 夜间上限 × 此比例（至少 1）
  INTERVAL_NIGHT: 7,     // 保护期后首晚刷新间隔（秒），随天数/战力渐快
  INTERVAL_NIGHT_MIN: 4,
  INTERVAL_DAY: 20,
};

// 某游戏日 / 某玩家战力下的僵尸生成预算；保护期内返回 null（不刷）
// 数量与高级僵尸出现率随天数爬坡，玩家战力（等级/护甲/武器）加成，全部封顶保证可玩性
export function zombieBudget(day, power = 0, isNight = true) {
  const C = ZOMBIE_CFG;
  if (day <= C.PROTECT_DAYS) return null;
  const n = day - C.PROTECT_DAYS;                       // 保护期结束后第几天
  const maxNight = Math.min(
    C.BASE_NIGHT + Math.floor((n - 1) * C.RAMP_PER_DAY) + Math.floor(power / 5),
    C.NIGHT_CAP
  );
  const max = isNight ? maxNight : Math.max(1, Math.round(maxNight * C.DAY_FRACTION));
  const interval = isNight
    ? Math.max(C.INTERVAL_NIGHT_MIN, C.INTERVAL_NIGHT - (n - 1) * 0.4 - power * 0.05)
    : C.INTERVAL_DAY;
  // 高级僵尸渐进解锁：天数为主、战力为辅，概率封顶（首晚全 Lv1）
  const lv2P = Math.min(0.35 * Math.max(0, (day - 6) / 4) + 0.15 * Math.max(0, (power - 8) / 20), 0.45);
  const lv3P = Math.min(0.30 * Math.max(0, (day - 10) / 6) + 0.15 * Math.max(0, (power - 16) / 25), 0.35);
  return { max, interval, lv2P, lv3P };
}

// 掉落表（几率受感知「拾荒」加成）
export const ZOMBIE_LOOT = [
  { chance: 0.30, type: 'ammo',   make: (lvl) => (lvl >= 2 && Math.random() < 0.4)
      ? { id: 'bolt', n: 1 + Math.floor(Math.random() * 3) }
      : { id: 'arrow', n: 2 + Math.floor(Math.random() * 4) } },
  { chance: 0.15, type: 'food',   make: () => (Math.random() < 0.6)
      ? { id: 'raw_meat', n: 1 + Math.floor(Math.random() * 2) }
      : { id: 'berry', n: 1 + Math.floor(Math.random() * 3) } },
  { chance: 0.10, type: 'weapon', make: (lvl) => {
      if (lvl >= 2 && Math.random() < 0.25) return { id: 'bow', n: 1 };
      const tiers = ['wood', 'iron', 'steel'].filter(t => ['wood','iron','steel'].indexOf(t) <= lvl - 1);
      const tier = tiers[Math.floor(Math.random() * tiers.length)];
      const kind = ['hammer', 'club', 'knife'][Math.floor(Math.random() * 3)];
      return { id: `${tier}_${kind}`, n: 1 };
    } },
  { chance: 0.08, type: 'plugin', make: () => {
      const pool = ['mod_sharp', 'mod_quick', 'mod_crit', 'mod_scope', 'mod_armor', 'mod_light', 'mod_pack', 'mod_scav',
        'mod_bleed', 'mod_stun', 'mod_head', 'mod_cripple', 'mod_aoe', 'mod_pierce'];   // M7：插件池扩充
      return { id: pool[Math.floor(Math.random() * pool.length)], n: 1 };
    } },
  { chance: 0.40, type: 'material', make: () => ({ id: 'bone', n: 1 + Math.floor(Math.random() * 2) }) },   // 骨头：熬胶水原料
  { chance: 0.25, type: 'material', make: () => ({ id: 'cloth', n: 1 + Math.floor(Math.random() * 2) }) },   // 布料：绷带/缝纫原料
];

// ---------- 敌人系统 v2：三大级 × 五职业（docs/ENEMIES-DESIGN.md E1） ----------
// 大级 TIER = ZOMBIE_CFG.LEVELS（一般1/疯狂2/辐射3，攻防血速全面递增）；
// 职业 JOB = 乘数 + 专属技能 + 掉落 + 权重，15 变体 = TIER 基准 × JOB 乘数
// E4：mod 插件 id 池（soldier 掉落随机抽取用）
const PLUGIN_IDS = Object.keys(ITEMS).filter(k => ITEMS[k].kind === 'plugin');

export const ENEMY_CFG = {
  JOBS: {
    // common：兼容缺省（旧签名 new Zombie(g, level, x, y, z)），全乘数 1.0 不生成不参与权重
    common:     { name: '普通僵尸', icon: '🧟', gender: 'm', hp: 1.00, dmg: 1.00, speed: 1.00, armorPct: 0,    xp: 1.00, weight: 0,    minDay: 1, loot: null,    skills: [] },
    housewife:  { name: '家庭妇女', icon: '👩', gender: 'f', hp: 0.90, dmg: 0.85, speed: 1.05, armorPct: 0,    xp: 0.90, weight: 0.30, minDay: 1, loot: 'housewife',  skills: ['scream', 'spatula'] },
    doctor:     { name: '医生',     icon: '👩‍⚕️', gender: 'f', hp: 0.95, dmg: 0.90, speed: 1.00, armorPct: 0,    xp: 1.00, weight: 0.15, minDay: 1, loot: 'doctor',     skills: ['heal', 'infect'] },
    clerk:      { name: '文员',     icon: '🧔', gender: 'm', hp: 0.80, dmg: 0.80, speed: 1.10, armorPct: 0,    xp: 0.90, weight: 0.25, minDay: 1, loot: 'clerk',      skills: ['dodge', 'morale'] },
    lumberjack: { name: '伐木工',   icon: '🪓', gender: 'm', hp: 1.35, dmg: 1.30, speed: 0.90, armorPct: 0,    xp: 1.30, weight: 0.20, minDay: 4, loot: 'lumberjack', skills: ['windup', 'armorbreak'] },
    soldier:    { name: '特种兵',   icon: '🪖', gender: 'm', hp: 1.30, dmg: 1.25, speed: 1.00, armorPct: 0.25, xp: 1.50, weight: 0.10, minDay: 6, loot: 'soldier',    skills: ['plate', 'roll', 'shoot'] },
  },
  // 技能元数据声明（E3 实现行为，E1 仅数据）
  SKILLS: {
    scream:      { name: '尖叫召集', hook: 'onDamaged',  cd: 15, radius: 12 },
    spatula:     { name: '锅铲连击', hook: 'onAttackHit', chance: 0.20, mul: 0.6 },
    heal:        { name: '战地急救', hook: 'tick',       cd: 12, pct: 0.08, calm: 4 },
    infect:      { name: '感染采样', hook: 'onAttackHit', slow: 3 },
    dodge:       { name: '胆小侧闪', hook: 'onDamaged',  chance: 0.25, cd: 2, dist: 1.5 },
    morale:      { name: '抱团士气', hook: 'tick',       radius: 4, dmg: 1.15, spd: 1.10, need: 2 },
    windup:      { name: '蓄力劈砍', hook: 'onWindup',   t: 0.6, mul: 1.6, punish: 0.8 },
    armorbreak:  { name: '破甲锤击', hook: 'onAttackHit', shred: 2, dur: 5, cap: 6 },
    plate:       { name: '防弹插板', hook: 'passive',    headMul: 0.6 },
    roll:        { name: '战术翻滚', hook: 'aimed',      chance: 0.30, cd: 3, dist: 2 },
    shoot:       { name: '军规点射', hook: 'tick',       range: [4, 10], windup: 0.8, mul: 0.8, interval: 1.5, burst: 3, tierMin: 3 },
  },
  // 精英变体（E5 实现，数据位预留）
  ELITE: { chance: 0.05, hp: 1.5, scale: 1.2, prefix: '狂暴·' },
  // 夜晚重职业倾斜（权重 ×N 后重新归一化）
  NIGHT_BOOST: { lumberjack: 1.4, soldier: 1.4 },

  // E4 职业专属掉落表：与通用 ZOMBIE_LOOT 叠加判定（格式同：{chance, make(lvl)}，受拾荒 dropMul 加成）
  JOB_LOOT: {
    housewife: [
      { chance: 0.40, make: () => ({ id: 'cloth', n: 2 + Math.floor(Math.random() * 2) }) },   // 布料 ×2-3
      { chance: 0.30, make: () => (Math.random() < 0.5 ? { id: 'berry', n: 1 + Math.floor(Math.random() * 2) } : { id: 'cooked_meat', n: 1 }) },   // 浆果/熟食（设计稿“罐头”无对应物品，用熟食）
    ],
    doctor: [
      { chance: 0.50, make: () => ({ id: 'bandage', n: 1 }) },   // 绷带：医疗物资主来源
      { chance: 0.25, make: () => ({ id: 'medkit', n: 1 }) },    // 医疗包
    ],
    clerk: [
      { chance: 1.00, make: () => ({ id: 'bone', n: 2 }) },   // 骨头 ×2 必带（携带文件时的零碎）
    ],
    lumberjack: [
      { chance: 0.60, make: () => ({ id: 'log', n: 2 + Math.floor(Math.random() * 3) }) },   // 原木 ×2-4
      { chance: 0.25, make: () => ({ id: 'iron_ore', n: 1 }) },   // 铁矿石：工具链补给
    ],
    soldier: [
      { chance: 0.45, make: () => ({ id: 'bolt', n: 2 + Math.floor(Math.random() * 2) }) },   // 弩箭 ×2-3
      { chance: 0.20, make: () => ({ id: 'iron_ingot', n: 1 }) },   // 铁锭
      // mod 插件：基准 0.10 ×1.5 = 0.15，随机一种插件（设计稿“mod 插件概率 ×1.5”）
      { chance: 0.15, make: () => ({ id: PLUGIN_IDS[Math.floor(Math.random() * PLUGIN_IDS.length)], n: 1 }) },
    ],
  },
};

// E4 大级名前缀（死亡 toast/HUD 名牌用；一般无前缀）
export const TIER_PREFIX = { 1: '', 2: '疯狂·', 3: '辐射·' };
// E6：大级名牌色（一般白 / 疯狂橙 / 辐射绿）
export const TIER_COLOR = { 1: '#ffffff', 2: '#ffa726', 3: '#7fff7f' };

// 变体最终数值：TIER 基准 × JOB 乘数（hp/dmg/xp 取整，speed 保留 2 位）
export function enemyStats(tier, job = 'common') {
  const base = ZOMBIE_CFG.LEVELS[Math.min(3, Math.max(1, tier)) - 1];
  const J = ENEMY_CFG.JOBS[job] ?? ENEMY_CFG.JOBS.common;
  return {
    tier, job,
    hp: Math.round(base.hp * J.hp),
    damage: Math.round(base.damage * J.dmg),
    speed: +(base.speed * J.speed).toFixed(2),
    detect: base.detect,
    scale: base.scale,
    xp: Math.round(base.xp * J.xp),
    armorPct: J.armorPct,
    name: J.name, icon: J.icon, gender: J.gender,
    loot: J.loot,
    skills: J.skills,
  };
}

// 职业抽取：minDay 门槛（未到权重 0）→ 夜晚重职业 ×NIGHT_BOOST → 归一化 → rand 落点
export function pickJob(day, isNight, rand = Math.random) {
  const entries = Object.entries(ENEMY_CFG.JOBS)
    .filter(([key, J]) => J.weight > 0 && day >= J.minDay)
    .map(([key, J]) => [key, J.weight * (isNight ? (ENEMY_CFG.NIGHT_BOOST[key] ?? 1) : 1)]);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [key, w] of entries) {
    if (r < w) return key;
    r -= w;
  }
  return entries[entries.length - 1]?.[0] ?? 'common';
}

// 僵尸蓝图掉落概率（每次击杀；从未学会的图纸中随机抽一张）
export const PLAN_DROP_CHANCE = 0.07;

// 图纸 learn 组 → 解锁的配方组名称（学习成功 toast 用）
export const PLAN_GROUPS = {
  bow: '弓', crossbow: '弩与弩箭', arrow: '箭矢', sword: '铁剑',
  bandage: '绷带', armor: '皮甲', iron_armor: '全套铁甲装备',
};

// ---------- 动物 ----------
export const ANIMAL_CFG = {
  MAX: 8, SPAWN_INTERVAL: 9,
  hp: 20, xp: 12, drop: 'raw_meat',
  drop2: 'leather', drop2Chance: 0.7,   // 猪额外掉落皮革（用于装备制作）
};

// ============================================================
// B4 生态区专属怪（docs/BIOMES-DESIGN.md §7）—— 数据表驱动，平衡调整不改代码
// SpecialMob extends Zombie 复用血条/掉落/图鉴链路；冰霜狼复用 Animal 四足骨架
// 生成： EntityManager.spawnSpecial —— 区内怪物预算的 12% 份额给专属怪，落点强制本区
// ============================================================
export const SPECIAL_CFG = {
  charred_husk: {
    name: '焦骸', icon: '💀', biome: 'ember', tierLevel: 2,
    hp: 49, damage: 14, speed: 2.9, scale: 1.0, detect: 14, xp: 45,
    explode: { t: 1.5, r: 3, dmg: 30, particles: 24 },   // 死亡自爆：hp≤0 → 1.5s 引信（躯干闪烁+红圈）→ 3m 范围 30 伤
    drop: [{ id: 'coal', n: 1, chance: 0.4 }],           // 煤炭 0.4（材料必掉 ×1 在 die() 内）
  },
  dune_raider: {
    name: '沙匪', icon: '🏹', biome: 'desert', tierLevel: 2,
    hp: 77, damage: 16, speed: 2.7, scale: 1.0, detect: 16, xp: 55,
    throwSpear: { cd: 2, dmg: 16, min: 6, max: 10 },     // 游走投矛：保持 6-10m（近则后退），cd 2s 弹道可视可侧闪
    drop: [{ id: 'arrow', n: 2, chance: 0.5 }],
  },
  frost_wolf: {
    name: '冰霜狼', icon: '🐺', biome: 'snow', tierLevel: 3,
    hp: 90, damage: 20, speed: 3.4, scale: 1.1, detect: 18, xp: 70,
    chill: { dur: 2.5 },                                  // 寒息：命中玩家附加 chill 2.5s（移速 ×0.7 + 淡蓝 vignette）
    pack: true, moraleMul: 1.3,                           // 群猎：成对生成；同伴被杀 → 剩余狼攻速 ×1.3
    drop: [{ id: 'raw_meat', n: 2, chance: 1.0 }],
  },
};

// ============================================================
// 武器/护甲 v2 —— 品级系统（108 武器 + 72 护甲 + 技能书 + 钢锭）
// 设计文档：docs/WEAPONS-DESIGN.md（M1 数据层）
// ============================================================

// ---------- 武器材质三档（独立于工具 wood 档，旧存档安全） ----------
export const W_TIER = {
  stone: { name: '石', color: 0x9a9a92, css: '#9a9a92', mul: 1.0 },
  iron:  { name: '铁', color: 0xc8cdd6, css: '#c8cdd6', mul: 1.6 },
  steel: { name: '钢', color: 0x7e8fa0, css: '#7e8fa0', mul: 2.5 },
};
export const W_TIER_ORDER = ['stone', 'iron', 'steel'];

// ---------- 六类武器基准（damage=base×mul×(1+(lv-1)×0.08)；rate 每级 -rateStep，下限 0.3） ----------
// M9：武器特技说明（tooltip/制作列表展示）
export const WEAPON_TRAIT_TXT = {
  knife:    '特技：概率流血（3s）· 斩杀判定触发断头一击',
  hammer:   '特技：震地 AOE 波及扇形内其他敌人并减速',
  club:     '特技：击飞目标 · 爆头伤害翻三倍',
  spear:    '特技：直线贯穿多个目标 · 致残减速',
  bow:      '特技：流血箭 · 12m 外命中不惊动目标（潜行狙击）',
  crossbow: '特技：重伤出血（5s）· 直线贯穿',
};

export const W_CLASSES = [
  { key: 'knife',    cn: '刀', icon: '刀', group: 'melee',  dmg: 12, rate: 0.50, rateStep: 0.028, knock: 0.8, reach: 2.6 },
  { key: 'hammer',   cn: '锤', icon: '锤', group: 'melee',  dmg: 18, rate: 1.25, rateStep: 0.046, knock: 2.4, reach: 2.8 },
  { key: 'club',     cn: '棍', icon: '棍', group: 'melee',  dmg: 9,  rate: 0.85, rateStep: 0.038, knock: 1.6, reach: 2.8 },
  { key: 'spear',    cn: '枪', icon: '枪', group: 'melee',  dmg: 14, rate: 0.90, rateStep: 0.036, knock: 1.0, reach: 3.6 },
  { key: 'bow',      cn: '弓', icon: '弓', group: 'ranged', dmg: 13, rate: 1.10, rateStep: 0.096, ammo: 'arrow' },
  { key: 'crossbow', cn: '弩', icon: '弩', group: 'ranged', dmg: 24, rate: 1.90, rateStep: 0.100, ammo: 'bolt' },
];

// ---------- 特技参数表（M4/M5 接线用；p/数值均为 lv 的函数） ----------
export const HEADSHOT_MUL = 1.5;   // 头部命中通用增伤
export const WEAPON_FX = {
  knife:    { bleed: { dps: lv => 2 + 0.4 * lv, dur: 4 }, behead: { p: lv => 0.08 + 0.02 * lv } },
  hammer:   { aoe: { arc: Math.PI / 3, radius: lv => 3.5 + 0.1 * lv, mul: 0.6 },
              stun: { p: lv => 0.25 + 0.02 * lv, dur: 2 } },
  club:     { launch: { vy: 3.5 }, headshot: { p: lv => 0.15 + 0.02 * lv, mul: 3 } },
  spear:    { cripple: { p: lv => 0.30 + 0.03 * lv, dur: 4 },
              pierce: { arc: 8 * Math.PI / 180, range: lv => 3.6 + 0.1 * lv, mul: 0.7, max: lv => 3 + Math.floor(lv / 2) } },
  bow:      { stealth: 12, bleed: { dps: lv => 1.5 + 0.3 * lv, dur: 3 } },
  crossbow: { bleed: { dps: lv => 3 + 0.5 * lv, dur: 5 } },
};

// ---------- 技能书与解锁公式 ----------
// 累计本数 n：gi=floor(n/3) → tierIdx=floor(gi/6)、lvl=gi%6+1；0 本=石1 免费；满级 51 本
export const BOOKS = {
  knife:    { item: 'book_knife',    cn: '刀谱' },  hammer: { item: 'book_hammer',  cn: '锤谱' },
  club:     { item: 'book_club',     cn: '棍谱' },  spear:  { item: 'book_spear',   cn: '枪谱' },
  bow:      { item: 'book_bow',      cn: '弓谱' },  crossbow: { item: 'book_crossbow', cn: '弩谱' },
};
export function unlockByBooks(count) {
  const gi = Math.min(17, Math.floor(Math.max(0, count) / 3));   // 钳到 17（钢6 满级），超量不越界
  const tierIdx = Math.min(2, Math.floor(gi / 6));
  return { tier: W_TIER_ORDER[tierIdx], tierIdx, lvl: gi % 6 + 1, gi, maxed: count >= 51 };
}
export function booksForTierLvl(tier, lvl) {   // 解锁某材质某级所需累计本数（非法入参 Infinity）
  const ti = W_TIER_ORDER.indexOf(tier);
  return (ti < 0 || ti > 2 || lvl < 1 || lvl > 6) ? Infinity : (ti * 6 + lvl - 1) * 3;
}

// ---------- 解析器（M4/M5 战斗接线用） ----------
const W_ID_RE = /^(stone|iron|steel)_(knife|hammer|club|spear|bow|crossbow)_l([1-6])$/;
const A_ID_RE = /^(stone|iron|steel)_armor_(helm|chest|legs|boots)_l([1-6])$/;
export function weaponInfo(id) {
  const m = W_ID_RE.exec(id); if (!m) return null;
  const cls = W_CLASSES.find(c => c.key === m[2]);
  return { ...ITEMS[id], mat: m[1], cls: m[2], lv: +m[3], group: cls.group, fx: WEAPON_FX[m[2]], clsDef: cls };
}
export function armorInfo(id) {
  const m = A_ID_RE.exec(id); if (!m) return null;
  return { ...ITEMS[id], mat: m[1], armorSlot: m[2], lv: +m[3] };
}

// ---------- 护甲部位基准（减伤：受伤乘子 = A/(A+ARMOR_REDUCE)） ----------
const ARMOR_SLOTS = [
  { key: 'helm',  slot: 'head',  cn: '头盔', icon: '盔', base: 2 },
  { key: 'chest', slot: 'chest', cn: '胸甲', icon: '甲', base: 4 },
  { key: 'legs',  slot: 'legs',  cn: '护腿', icon: '腿', base: 3 },
  { key: 'boots', slot: 'boots', cn: '靴子', icon: '靴', base: 1 },
];
export const ARMOR_REDUCE = 30;

// ---------- 自动生成 108 件武器 ----------
for (const c of W_CLASSES) {
  for (const mat of W_TIER_ORDER) {
    const t = W_TIER[mat];
    for (let lv = 1; lv <= 6; lv++) {
      const id = `${mat}_${c.key}_l${lv}`;
      const dmg = Math.round(c.dmg * t.mul * (1 + (lv - 1) * 0.08) * 10) / 10;
      const rt = Math.max(0.3, Math.round((c.rate - (lv - 1) * c.rateStep) * 100) / 100);
      ITEMS[id] = {
        name: `${t.name}${lv}级${c.cn}`, icon: c.icon, color: t.color, css: t.css,
        kind: c.group, stack: 1, tier: mat, lv, cls: c.key,
        damage: dmg,
        rate: rt,
        knock: c.knock, reach: c.reach,
        ...(c.ammo ? { ammo: c.ammo } : {}),
        desc: `${c.group === 'melee' ? '近战' : '远程'}·伤害 ${dmg} · 攻击间隔 ${rt}s`
          + (c.ammo ? ` · 消耗${c.ammo === 'arrow' ? '箭矢' : '弩箭'}` : '')
          + `\n${WEAPON_TRAIT_TXT[c.key]}`,
      };
    }
  }
}

// ---------- 自动生成 72 件护甲 ----------
for (const s of ARMOR_SLOTS) {
  for (const mat of W_TIER_ORDER) {
    const t = W_TIER[mat];
    for (let lv = 1; lv <= 6; lv++) {
      const armor = Math.round(s.base * t.mul * (1 + (lv - 1) * 0.10) * 10) / 10;
      ITEMS[`${mat}_armor_${s.key}_l${lv}`] = {
        name: `${t.name}${lv}级${s.cn}`, icon: s.icon, color: t.color, css: t.css,
        kind: 'armor', stack: 1, tier: mat, lv,
        armor, equip: s.slot,
        desc: `${s.cn}·护甲值 ${armor}（受伤乘子 ${(armor / (armor + ARMOR_REDUCE) * 100).toFixed(0)}%）`,
      };
    }
  }
}

// ---------- 技能书物品 + 钢锭 ----------
for (const [cls, b] of Object.entries(BOOKS)) {
  ITEMS[b.item] = {
    name: b.cn, icon: '书', color: 0xd9c27a, css: '#d9c27a', kind: 'book', stack: 99,
    desc: `研读提升${cls === 'crossbow' ? '弩' : cls} 类武器熟练度（打怪掉落）`,
  };
}
ITEMS.steel_ingot = {
  name: '钢锭', icon: '钢', color: 0x7e8fa0, css: '#7e8fa0', kind: 'material', stack: 64,
  desc: '钢制武器/护甲原料（熔炉：铁锭×2 + 煤）',
};

// ---------- M9：物品功效说明补全（悬停 tooltip 数据源） ----------
const ARMOR_SLOT_CN = { head: '头部', chest: '躯干', legs: '腿部', boots: '脚部' };
for (const id of ['leather_helm', 'iron_helm', 'steel_helm', 'leather_vest', 'iron_chest', 'steel_chest', 'leather_pants', 'iron_pants', 'steel_pants', 'leather_boots', 'iron_boots', 'steel_boots', 'leather_armor']) {
  const it = ITEMS[id], pct = Math.round(it.armor / (it.armor + ARMOR_REDUCE) * 100);
  it.desc = `${ARMOR_SLOT_CN[it.equip]}护甲·护甲值 ${it.armor}（受伤 -${pct}%）`
    + (it.sockets ? ` · 插件槽 ${it.sockets}` : '');
}
const TOOL_DESC = {
  sword:   d => `近战武器·伤害 ${d.damage} · 攻击间隔 ${d.rate}s（均衡型）`,
  pickaxe: d => `工具/武器·伤害 ${d.damage} · 挖掘石头与矿石更快`,
  axe:     d => `工具/武器·伤害 ${d.damage} · 砍树采集原木更快`,
  shovel:  d => `工具/武器·伤害 ${d.damage} · 挖掘泥土沙子更快`,
  hammer:  d => `近战武器·伤害 ${d.damage} · 攻击间隔 ${d.rate}s（慢速高伤）`,
  club:    d => `近战武器·伤害 ${d.damage} · 击退强（廉价过渡）`,
  knife:   d => `近战武器·伤害 ${d.damage} · 攻速极快（割裂流）`,
};
for (const id of Object.keys(ITEMS)) {
  const m = id.match(/^(wood|iron|steel)_(sword|pickaxe|axe|shovel|hammer|club|knife)$/);
  if (m) ITEMS[id].desc = TOOL_DESC[m[2]](ITEMS[id]);
}
const DESC_PATCH = {
  log: '原木 · 砍树获得；木板/木棍原料，可作燃料',
  plank: '木板 · 建筑材料；工作台/篝火等木制品原料',
  stick: '木棍 · 几乎所有工具与武器的手柄材料',
  stone: '石头 · 石质工具/武器原料，可搭建熔炉/石制建筑',
  dirt: '泥土 · 挖掘地表获得，可填坑搭路',
  sand: '沙子 · 河边沙滩采集；熔炼成玻璃的原料',
  ash: '焦土 · 火烧地地表，可搭建暗色建筑',
  ember: '余烬 · 火烧地发光矿块；可作燃料（与煤同效）',
  snow: '雪块 · 雪地地表，可搭建白色建筑',
  coal: '煤 · 熔炉/篝火燃料（燃烧时间最长）',
  iron_ore: '铁矿石 · 石镐开采；熔炉熔炼成铁锭',
  iron_ingot: '铁锭 · 铁质工具/武器/护甲的通用原料',
  glass: '玻璃 · 沙子熔炼而成；透明方块，也是玻璃瓶原料',
  leather: '皮革 · 猎杀动物剥取；皮甲/背包/绷带材料',
  bone: '骨头 · 僵尸掉落；胶水与骨器原料',
  cloth: '布料 · 护甲衬料与绷带材料',
  fiber: '植物纤维 · 采集草丛获得；布料与线的原料',
  thread: '线 · 纤维捻成；缝制高级装备所需',
  glue: '胶水 · 骨头熬制；粘合插件与装备的辅料',
  iron_wire: '铁线 · 铁锭拉丝；弩与机械的必需件',
  workbench: '工作台 · 放置后靠近可解锁全部高级配方',
  campfire: '篝火 · 放置后可烤肉/照明/取暖（需燃料）',
  furnace: '熔炉 · 放置后可熔炼矿石/烧制玻璃（需燃料）',
  raw_meat: '生肉 · 直接吃可能腹泻；篝火烤成熟肉更佳',
  berry: '浆果 · 少量充饥并补充水分',
  bottle_empty: '空瓶 · 在水边右键装水（脏水需煮沸）',
  bottle_dirty: '脏水 · 直接喝可能腹泻；篝火煮沸后变净水',
  bottle_clean: '净水 · 安全饮用水，恢复大量水分',
  cup_dirty: '脏水杯 · 直接喝可能腹泻；煮沸后可用',
  cup_clean: '净水杯 · 安全饮用水',
  arrow: '箭矢 · 弓的弹药（射出后有概率可拾回）',
  bolt: '弩箭 · 弩的弹药（单发伤害高于弓）',
  pack_canvas: '帆布背包 · 装备后背包格数 +6，带 1 个插件槽（皮革×5+线×2 制作）',
  pack_explorer: '探险背包 · 高级背包：背包格数 +12，带 2 个插件槽（皮甲级材料制作）',
  bow: '远程武器·伤害 15 · 拉弓射击消耗箭矢；12m 外命中不惊动目标',
  crossbow: '远程武器·伤害 26 · 装填慢但单发伤害远高于弓；重伤出血',
};
for (const [id, d] of Object.entries(DESC_PATCH)) if (ITEMS[id]) ITEMS[id].desc = d;

// ---------- M8：v2 武器/护甲配方（工作台，熟练度解锁） ----------
// 武器：石质 圆石 n+2 + 木棍 2；铁质 铁锭 n+1 + 木棍 2；钢制 钢锭 n + 木棍 1（设计 3.4）
for (const c of W_CLASSES) {
  for (const mat of W_TIER_ORDER) {
    for (let lv = 1; lv <= 6; lv++) {
      const n = mat === 'stone' ? lv + 2 : mat === 'iron' ? lv + 1 : lv;
      const core = mat === 'stone' ? { stone: n } : mat === 'iron' ? { iron_ingot: n } : { steel_ingot: n };
      RECIPES.push({
        out: `${mat}_${c.key}_l${lv}`, n: 1,
        cost: { ...core, stick: mat === 'steel' ? 1 : 2 },
        station: 'workbench',
        time: c.group === 'melee' ? 2 + 0.2 * lv : 3 + 0.3 * lv,
        unlock: { cls: c.key, mat, lv },   // 熟练度解锁（crafting.check 拦截）
      });
    }
  }
}
// 护甲：材料 + 布料 2（熟练度不限制，走 M6 材质门槛：铁质需 ironWeapon/钢制需钢锭）
for (const s of ARMOR_SLOTS) {
  for (const mat of W_TIER_ORDER) {
    for (let lv = 1; lv <= 6; lv++) {
      const n = mat === 'stone' ? lv + 2 : mat === 'iron' ? lv + 1 : lv;
      const core = mat === 'stone' ? { stone: n } : mat === 'iron' ? { iron_ingot: n } : { steel_ingot: n };
      RECIPES.push({
        out: `${mat}_armor_${s.key}_l${lv}`, n: 1,
        cost: { ...core, cloth: 2 },
        station: 'workbench',
        time: 2 + 0.2 * lv,
      });
    }
  }
}
