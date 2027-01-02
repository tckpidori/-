export const GOODS = {
  food: { id: 'food', name: 'Провизия', base: 14 },
  timber: { id: 'timber', name: 'Древесина', base: 19, mat: true },
  sugar: { id: 'sugar', name: 'Сахар', base: 25 },
  cotton: { id: 'cotton', name: 'Хлопок', base: 31 },
  iron: { id: 'iron', name: 'Железо', base: 37, mat: true },
  rum: { id: 'rum', name: 'Ром', base: 43 },
  tobacco: { id: 'tobacco', name: 'Табак', base: 49 },
  cocoa: { id: 'cocoa', name: 'Какао', base: 54 },
  coffee: { id: 'coffee', name: 'Кофе', base: 60 },
  powder: { id: 'powder', name: 'Порох', base: 56, mat: true },
  cloth: { id: 'cloth', name: 'Парусина', base: 66, mat: true },
  tools: { id: 'tools', name: 'Инструменты', base: 78, mat: true },
  spice: { id: 'spice', name: 'Пряности', base: 112 },
  weapons: { id: 'weapons', name: 'Оружие', base: 126 },
  silk: { id: 'silk', name: 'Шёлк', base: 165 },
  silver: { id: 'silver', name: 'Серебро', base: 225 },
  // Запрещённый товар: продаётся только на чёрных рынках, сбывается через скупщиков
  contraband: { id: 'contraband', name: 'Контрабанда', base: 95, illegal: true },
};
export const GOOD_LIST = Object.keys(GOODS);
export const LEGAL_GOODS = GOOD_LIST.filter((g) => !GOODS[g].illegal);
// Провизия: сколько человек кормит одна мера в сутки
export const MEN_PER_FOOD = 40;
