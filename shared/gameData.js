// Shared Single Source of Truth for Rich Rally (Client + Server)

export const N_TILES = 36;
export const START_CASH = 10000;
export const SALARY = 1800;
export const RENT_RATES = [0.2, 0.5, 1.0, 1.65];
export const LEVEL_NAMES = ['空地', '小屋', '别墅', '大楼'];

export const WORLDS = [
  {
    id: 'sunset', emoji: '🌅', name: '落日海港', tag: '经典热土',
    skyTop: '#3e54a3', skyMid: '#f68657', skyBot: '#ffd166',
    sea: 0x1ba3c6, court: 0xd96638, islandRim: 0x168065, sunColor: 0xffe2b0, ambColor: 0xffd5b8, fog: 0xf4976c
  },
  {
    id: 'sakura', emoji: '🌸', name: '樱花游园', tag: '春日乐园',
    skyTop: '#56a8f5', skyMid: '#b5e3ff', skyBot: '#ffe4ef',
    sea: 0x38bdf8, court: 0x6cc267, islandRim: 0x2e8b57, sunColor: 0xfff5e4, ambColor: 0xffe6f2, fog: 0xcfeaff
  },
  {
    id: 'neon', emoji: '🌃', name: '霓虹海湾', tag: '电音派对',
    skyTop: '#0b0e29', skyMid: '#231955', skyBot: '#6a1b9a',
    sea: 0x0f2557, court: 0x262b5c, islandRim: 0x00d4ff, sunColor: 0x7dd3fc, ambColor: 0x8b5cf6, fog: 0x1b1542
  }
];

export const ZONES = [
  '#ff6b9d', '#ff9f43', '#ffd426', '#2ed573', '#18dcff',
  '#5352ed', '#a55eea', '#ff4757', '#ff6348', '#ffa502'
];

export const SPECIAL_COLORS = {
  start: '#ffd426', chance: '#38bdf8', tax: '#a78bfa',
  shop: '#2dd4bf', forge: '#fb923c', jail: '#94a3b8',
  park: '#4ade80', bank: '#fbbf24'
};

export const BOARD_LAYOUT = [
  ['start', '起点'], ['p', 0, '樱花路', 1000], ['chance', '机会'], ['p', 0, '糖果街', 1100], ['forge', '锻造炉'],
  ['p', 1, '橘子港', 1250], ['p', 1, '阳光道', 1350], ['tax', '税务局'], ['p', 2, '青柠巷', 1500],
  ['jail', '监狱'], ['p', 2, '金沙湾', 1600], ['shop', '构筑店'], ['p', 3, '森林路', 1750], ['p', 3, '翡翠园', 1850],
  ['bank', '信贷银行'], ['p', 4, '海湾路', 2000], ['p', 4, '蓝湖苑', 2100], ['chance', '命运'],
  ['park', '遗物亭'], ['p', 5, '星空街', 2250], ['p', 5, '天际城', 2400], ['forge', '锻造炉'], ['p', 6, '紫藤路', 2550],
  ['p', 6, '梦幻岛', 2700], ['shop', '构筑店'], ['p', 7, '玫瑰湾', 2850], ['p', 7, '蜜桃街', 3000],
  ['bank', '信贷银行'], ['p', 8, '琥珀城', 3200], ['chance', '命运'], ['p', 8, '水晶港', 3400], ['tax', '奢侈税'],
  ['p', 9, '黄金道', 3600], ['p', 9, '皇冠湾', 3900], ['p', 9, '帝国广场', 4300], ['p', 0, '海港大道', 1200]
];

export const CHARS = [
  { charIdx: 0, ico: '🧢', name: '小福', color: '#00d4ff', accent: '#ff3b5c', hair: '#2563eb', traitName: '元气冲刺', traitDesc: '初始自带精准2步+；每回合首张移动牌返 ¥350' },
  { charIdx: 1, ico: '🎩', name: '阿财', color: '#ffb703', accent: '#fb5607', hair: '#1e1b4b', traitName: '地产大亨', traitDesc: '开局 +¥1,000；买地与升级永久额外 9 折' },
  { charIdx: 2, ico: '🎀', name: '多多', color: '#8338ec', accent: '#3a86ff', hair: '#fde047', traitName: '战术奇才', traitDesc: '每回合多抽 1 牌(手牌上限6)；打破坏牌奖 ¥400' },
  { charIdx: 3, ico: '🐱', name: '金宝', color: '#2ec4b6', accent: '#ff5d8f', hair: '#f472b6', traitName: '护盾招财猫', traitDesc: '开局自带 2 层免租盾；过/停起点补 1 盾(上限3)' }
];
export const getHeroSpec = p => CHARS[(p?.charIdx ?? p?.id ?? 0) % CHARS.length];

export const RELICS = [
  { id: 'double_sal', ico: '👑', name: '发薪翻倍券', desc: '过/停起点工资额外 +100%', price: 2200, style: '跑圈流' },
  { id: 'rent_king',  ico: '🏠', name: '包租公金印', desc: '你所有地产过路费 +35%', price: 2400, style: '收租流' },
  { id: 'builder',    ico: '🏗️', name: '基建狂魔锤', desc: '买地与升级费用永久 -25%', price: 2200, style: '建房流' },
  { id: 'gambler',    ico: '🃏', name: '千术赌徒骰', desc: '每回合抽牌 +1、行动点 +1', price: 2600, style: '过牌流' },
  { id: 'piggy',      ico: '💰', name: '复利存钱罐', desc: '回合结束获现金 6% 利息(上限1000)', price: 2000, style: '理财流' },
  { id: 'aegis',      ico: '🛡️', name: '反甲金钟罩', desc: '过路费/税费 -30%；耗护盾反扣地主 ¥1000', price: 2300, style: '龟甲反伤' },
  { id: 'combo',      ico: '⚡', name: '连击充能器', desc: '每回合打出第 2 张及以上牌奖 ¥550', price: 2100, style: '连招流' },
  { id: 'bomber',     ico: '💣', name: '爆破专家证', desc: '打破坏/陷阱牌时令随机对手失 ¥700', price: 2300, style: '破坏流' },
  { id: 'land_god',   ico: '🌟', name: '土地神祝福', desc: '每买下新地立即免费升至 Lv1 小屋', price: 2500, style: '扩张流' },
  { id: 'gear',       ico: '⚙️', name: '幸运齿轮',   desc: '随机掷骰步数自动 +1（最高 7 格）', price: 1900, style: '跑圈流' },
  { id: 'recycler',   ico: '♻️', name: '回收印钞机', desc: '每弃掉 1 张手牌奖 ¥450 且回复 1⚡', price: 2300, style: '弃牌流' },
  { id: 'wallst',     ico: '🏦', name: '华尔街黑卡', desc: '背负贷款时每回合 +1⚡ 且租金 +40%', price: 2400, style: '杠杆借贷' },
  { id: 'shark',      ico: '🦈', name: '资本巨鳄牙', desc: '每次收购/拆毁对手地产获 ¥900 赏金', price: 2400, style: '强拆收购' },
  { id: 'anvil',      ico: '⚒️', name: '大师铁砧',   desc: '每次选牌入库自动升级为「+」强化版', price: 2600, style: '锻造流' }
];

export const CARDS_DB = {
  step_2:    { id: 'step_2',    ico: '👣', name: '精准 2 步', kind: 'move',  rarity: 'common', price: 800,  cost: 1, upCost: 0, desc: '精确前进 2 格', upDesc: '0费精确前进 2 格' },
  step_4:    { id: 'step_4',    ico: '🏃', name: '精准 4 步', kind: 'move',  rarity: 'common', price: 900,  cost: 1, upCost: 0, desc: '精确前进 4 格', upDesc: '0费精确前进 4 格' },
  remote:    { id: 'remote',    ico: '🎯', name: '遥控骰子',  kind: 'move',  rarity: 'rare',   price: 1300, cost: 1, upCost: 0, desc: '自选前进 1~6 格', upDesc: '0费自选前进 1~8 格' },
  sprint:    { id: 'sprint',    ico: '🚀', name: '双骰暴走',  kind: 'move',  rarity: 'rare',   price: 1200, cost: 1, upCost: 1, desc: '冲刺前进 5~10 格', upDesc: '冲刺 7~12 格且奖¥400' },
  stay:      { id: 'stay',      ico: '✋', name: '原地停留',  kind: 'move',  rarity: 'rare',   price: 1200, cost: 1, upCost: 0, desc: '再触发一次当前格', upDesc: '0费再触发且奖¥400' },
  teleport:  { id: 'teleport',  ico: '🌀', name: '任意传送',  kind: 'move',  rarity: 'epic',   price: 1800, cost: 2, upCost: 1, desc: '瞬移至随机无主地', upDesc: '1费瞬移且买地减¥500' },
  cash_in:   { id: 'cash_in',   ico: '💵', name: '招财进宝',  kind: 'skill', rarity: 'common', price: 850,  cost: 1, upCost: 1, desc: '立刻获得 ¥850', upDesc: '立刻获得 ¥1,500' },
  shield:    { id: 'shield',    ico: '🛡️', name: '免租护盾',  kind: 'skill', rarity: 'common', price: 1000, cost: 1, upCost: 1, desc: '获得 1 层免租护盾', upDesc: '获得 2 层免租护盾' },
  dividend:  { id: 'dividend',  ico: '📈', name: '地产分红',  kind: 'skill', rarity: 'rare',   price: 1350, cost: 1, upCost: 1, desc: '每块自地领 ¥400', upDesc: '每块自地领 ¥650' },
  draw2:     { id: 'draw2',     ico: '✨', name: '灵感爆发',  kind: 'skill', rarity: 'rare',   price: 1400, cost: 0, upCost: 0, desc: '抽 2 牌且 +1 ⚡', upDesc: '抽 3 牌且 +2 ⚡' },
  free_up:   { id: 'free_up',   ico: '🏗️', name: '极速施工',  kind: 'skill', rarity: 'epic',   price: 1900, cost: 2, upCost: 1, desc: '免费升级一处自地', upDesc: '1费免费升一处自地' },
  salvage:   { id: 'salvage',   ico: '♻️', name: '废品变现',  kind: 'skill', rarity: 'common', price: 950,  cost: 0, upCost: 0, desc: '弃1随机牌得¥900抽1牌', upDesc: '弃1随机牌得¥1450抽1牌' },
  overhaul:  { id: 'overhaul',  ico: '🌪️', name: '全盘重洗',  kind: 'skill', rarity: 'rare',   price: 1400, cost: 1, upCost: 0, desc: '弃全手牌每张¥450抽2牌', upDesc: '0费弃全手牌每张¥700抽3牌' },
  loan_card: { id: 'loan_card', ico: '💳', name: '信用融资',  kind: 'skill', rarity: 'common', price: 800,  cost: 0, upCost: 0, desc: '立刻借 ¥2500(记¥1500债)', upDesc: '立刻借 ¥3600(记¥1500债)' },
  dump_debt: { id: 'dump_debt', ico: '📉', name: '债务转嫁',  kind: 'skill', rarity: 'epic',   price: 1750, cost: 1, upCost: 1, desc: '向首富甩¥1500债或收¥900', upDesc: '向首富甩¥2500债或收¥1400', isAttack: true },
  block:     { id: 'block',     ico: '🚧', name: '路障陷阱',  kind: 'skill', rarity: 'common', price: 900,  cost: 1, upCost: 0, desc: '指定格放路障拦人', upDesc: '0费放路障且奖¥350', isAttack: true },
  demolish:  { id: 'demolish',  ico: '💣', name: '拆迁爆破',  kind: 'skill', rarity: 'rare',   price: 1450, cost: 1, upCost: 1, desc: '对手建筑降 1 级', upDesc: '对手建筑直降 2 级', isAttack: true },
  takeover:  { id: 'takeover',  ico: '🤝', name: '强行收购',  kind: 'skill', rarity: 'epic',   price: 2000, cost: 2, upCost: 1, desc: '1.2倍价强抢Lv0~1敌地', upDesc: '1费抢Lv0~2敌地且原价买', isAttack: true },
  quake_tax: { id: 'quake_tax', ico: '🌋', name: '地产震荡',  kind: 'skill', rarity: 'rare',   price: 1500, cost: 1, upCost: 1, desc: '敌方每级建筑付你¥250', upDesc: '敌方每级建筑付你¥420', isAttack: true },
  siphon:    { id: 'siphon',    ico: '🧲', name: '资本收割',  kind: 'skill', rarity: 'epic',   price: 1850, cost: 2, upCost: 1, desc: '每位对手付你 ¥550', upDesc: '1费每位对手付你 ¥850', isAttack: true }
};

export const ALL_CARD_IDS = Object.keys(CARDS_DB);
export const STARTER_IDS = ['step_2', 'step_4', 'remote', 'cash_in', 'shield', 'salvage', 'block', 'loan_card'];
export const RARITY_COL = { common: '#94a3b8', rare: '#45e5ff', epic: '#c084fc' };
export const getRelic = id => RELICS.find(r => r.id === id);

// Rotating Global Market Events (trigger every 3 rounds, last 2 rounds)
export const MARKET_EVENTS = [
  { id: 'build_boom',   ico: '🏗️', name: '基建补贴季', desc: '买地与升级费用 -25%',               col: '#10b981' },
  { id: 'rent_fever',   ico: '🔥', name: '租金狂欢节', desc: '全图过路费 +40%',                   col: '#f43f5e' },
  { id: 'energy_surge', ico: '⚡', name: '能量过载周', desc: '全员每回合行动点 +1',               col: '#0ea5e9' },
  { id: 'payday_fest',  ico: '💎', name: '财富双倍圈', desc: '过/停起点工资额外翻倍',             col: '#f59e0b' },
  { id: 'bailout',      ico: '🛡️', name: '逆风补贴季', desc: '支付租金/税费后返还 20% 补贴金',    col: '#8b5cf6' }
];
export const getMarketEvent = id => MARKET_EVENTS.find(e => e.id === id) || null;

// Single source of truth for same-color district monopoly progress
export function zoneStats(tiles, zone, ownerId) {
  const zTiles = tiles.filter(x => x.type === 'p' && x.zone === zone);
  const owned = ownerId >= 0 ? zTiles.filter(x => x.owner === ownerId).length : 0;
  return {
    total: zTiles.length,
    owned,
    complete: zTiles.length > 0 && owned === zTiles.length,
    tiles: zTiles
  };
}

// 10% credit-discount early debt payoff at Bank
export function repayCostOf(debt) {
  return debt > 0 ? Math.max(100, Math.round(debt * 0.9 / 10) * 10) : 0;
}
