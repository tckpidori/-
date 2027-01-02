// Улучшения корабля. Цена уровня = цена корабля × cost[уровень]; материалы масштабируются размером.
//  fx   — прирост за уровень: множители складываются, затем применяются к базовым характеристикам.
//  shop — какого уровня мастерская нужна, чтобы вообще взяться за модуль (1 — любая).
//  Уровень модуля ограничен мастерской: 1-я ставит до 2-го, 2-я до 3-го, 3-я — любой.
export const MODULE_CATS = [['hull', 'Корпус'], ['sails', 'Паруса'], ['guns', 'Орудия'], ['crew', 'Команда'], ['hold', 'Трюм и приборы']];
export const SHOP_MAX = [0, 2, 3, 5];
export const MODULES = {
  // — Корпус —
  hull: { id: 'hull', cat: 'hull', name: 'Обшивка корпуса', icon: 'shield', max: 5, cost: [0.07, 0.1, 0.14, 0.19, 0.25], mats: { timber: 8, iron: 3 }, fx: { hull: 0.11 }, text: '+11% прочности корпуса' },
  armor: { id: 'armor', cat: 'hull', name: 'Двойные борта', icon: 'shield', max: 3, shop: 2, cost: [0.09, 0.14, 0.2], mats: { timber: 10, iron: 6 }, fx: { armor: 0.05, vmax: -0.012 }, text: '−5% урона по корпусу, −1,2% скорости' },
  copper: { id: 'copper', cat: 'hull', name: 'Медная обшивка днища', icon: 'fin', max: 3, cost: [0.08, 0.12, 0.17], mats: { iron: 5, tools: 2 }, fx: { vmax: 0.03, ground: -0.25 }, text: '+3% скорости, −25% урона от мелей' },
  bulkheads: { id: 'bulkheads', cat: 'hull', name: 'Переборки', icon: 'pump', max: 2, cost: [0.06, 0.1], mats: { timber: 7, tools: 3 }, fx: { flood: -0.3 }, text: 'Течь набирается на 30% медленнее' },
  keel: { id: 'keel', cat: 'hull', name: 'Свинцовый балласт', icon: 'fin', max: 2, shop: 2, cost: [0.05, 0.09], mats: { iron: 9 }, fx: { tender: -0.22, spread: -0.05 }, text: 'Корабль меньше кренится, −5% разброса' },
  pumps: { id: 'pumps', cat: 'hull', name: 'Помпы и запас досок', icon: 'pump', max: 3, cost: [0.04, 0.07, 0.11], mats: { timber: 4, tools: 2 }, fx: { repair: 0.25, fireproof: 0.25 }, text: '+25% к ремонту и тушению пожаров' },
  ram: { id: 'ram', cat: 'hull', name: 'Таран', icon: 'ram', max: 2, cost: [0.06, 0.12], mats: { iron: 8 }, fx: { ram: 0.9 }, text: '+90% урона тараном, вдвое меньше урона себе' },
  // — Паруса и рангоут —
  sails: { id: 'sails', cat: 'sails', name: 'Парусное вооружение', icon: 'sail', max: 4, cost: [0.07, 0.11, 0.16, 0.22], mats: { cloth: 4, timber: 3 }, fx: { vmax: 0.045, sails: 0.14 }, text: '+4,5% скорости, +14% прочности парусов' },
  rudder: { id: 'rudder', cat: 'sails', name: 'Руль и такелаж', icon: 'helm', max: 3, cost: [0.05, 0.09, 0.14], mats: { timber: 4, tools: 2 }, fx: { turn: 0.1, rig: 0.2 }, text: '+10% поворотливости, быстрее работа с парусами' },
  staysails: { id: 'staysails', cat: 'sails', name: 'Стаксели и кливера', icon: 'sail', max: 3, cost: [0.05, 0.08, 0.12], mats: { cloth: 5 }, fx: { upwind: 0.09 }, text: '+9% хода против ветра' },
  topsails: { id: 'topsails', cat: 'sails', name: 'Брамсели и лисели', icon: 'sail', max: 3, shop: 2, cost: [0.06, 0.1, 0.15], mats: { cloth: 6, timber: 2 }, fx: { vmax: 0.022, cruise: 0.04 }, text: '+2,2% скорости в бою, +4% хода на карте' },
  rigging: { id: 'rigging', cat: 'sails', name: 'Цепной такелаж', icon: 'link', max: 2, shop: 2, cost: [0.06, 0.11], mats: { iron: 6, tools: 2 }, fx: { sailArmor: 0.18 }, text: '−18% урона по парусам' },
  // — Орудия —
  carriage: { id: 'carriage', cat: 'guns', name: 'Орудийные станки', icon: 'cannon', max: 4, cost: [0.06, 0.1, 0.15, 0.21], mats: { iron: 4, tools: 3 }, fx: { reload: -0.07 }, text: '−7% времени перезарядки' },
  optics: { id: 'optics', cat: 'guns', name: 'Прицелы и угломеры', icon: 'scope', max: 3, cost: [0.05, 0.09, 0.14], mats: { tools: 4 }, fx: { spread: -0.14, range: 0.04 }, text: '−14% разброса, +4% дальности' },
  locks: { id: 'locks', cat: 'guns', name: 'Кремнёвые замки', icon: 'scope', max: 2, shop: 2, cost: [0.07, 0.12], mats: { tools: 4, iron: 2 }, fx: { reload: -0.05, spread: -0.06 }, text: '−5% перезарядки, −6% разброса' },
  bronze: { id: 'bronze', cat: 'guns', name: 'Бронзовые стволы', icon: 'cannon', max: 3, shop: 3, cost: [0.08, 0.13, 0.19], mats: { iron: 8, tools: 3 }, fx: { range: 0.05, dmg: 0.04 }, text: '+5% дальности, +4% урона' },
  chasers: { id: 'chasers', cat: 'guns', name: 'Погонные орудия', icon: 'bow', max: 2, cost: [0.08, 0.13], mats: { iron: 5, powder: 3 }, fx: {}, text: 'Носовые пушки сами бьют по цели впереди' },
  swivels: { id: 'swivels', cat: 'guns', name: 'Вертлюжные пушки', icon: 'pistol', max: 3, cost: [0.04, 0.07, 0.11], mats: { iron: 3, powder: 3 }, fx: { swivel: 1, boardDef: 0.05 }, text: 'Сами косят команду врага ближе 45 м' },
  furnace: { id: 'furnace', cat: 'guns', name: 'Калильная печь', icon: 'flame', max: 2, shop: 2, cost: [0.05, 0.09], mats: { iron: 5, tools: 2 }, fx: { heat: 0.35 }, text: 'Брандскугели поджигают на 35% чаще' },
  magazine: { id: 'magazine', cat: 'guns', name: 'Крюйт-камера', icon: 'keg', max: 3, cost: [0.04, 0.07, 0.1], mats: { timber: 5, iron: 2 }, fx: { ammoCap: 40 }, text: '+40 к запасу особых снарядов эскадры' },
  // — Команда —
  quarters: { id: 'quarters', cat: 'crew', name: 'Кубрики', icon: 'crew', max: 3, cost: [0.05, 0.08, 0.12], mats: { timber: 5, cloth: 2 }, fx: { crew: 0.13 }, text: '+13% мест для команды' },
  galley: { id: 'galley', cat: 'crew', name: 'Камбуз', icon: 'mug', max: 3, cost: [0.03, 0.05, 0.08], mats: { iron: 3, tools: 2 }, fx: { food: -0.1, lead: 0.25 }, text: '−10% расхода провизии, команда довольнее' },
  sickbay: { id: 'sickbay', cat: 'crew', name: 'Лазарет', icon: 'heart', max: 3, cost: [0.04, 0.07, 0.1], mats: { cloth: 4, tools: 2 }, fx: { crewSave: 0.08 }, text: '−8% потерь команды' },
  armory: { id: 'armory', cat: 'crew', name: 'Арсенал', icon: 'sabre', max: 3, cost: [0.05, 0.08, 0.12], mats: { iron: 4, powder: 2 }, fx: { board: 0.1 }, text: '+10% силы абордажа' },
  nets: { id: 'nets', cat: 'crew', name: 'Абордажные сети', icon: 'link', max: 2, cost: [0.03, 0.06], mats: { cloth: 5 }, fx: { boardDef: 0.15 }, text: 'Врагу на 15% труднее взять вас на абордаж' },
  // — Трюм и приборы —
  hold: { id: 'hold', cat: 'hold', name: 'Расширение трюма', icon: 'crate', max: 3, cost: [0.05, 0.08, 0.12], mats: { timber: 9 }, fx: { cargo: 0.16 }, text: '+16% вместимости' },
  secret: { id: 'secret', cat: 'hold', name: 'Потайной трюм', icon: 'lock', max: 3, cost: [0.05, 0.08, 0.12], mats: { timber: 6, tools: 2 }, fx: { hidden: 1 }, text: 'Прячет от досмотра десятую часть трюма' },
  instruments: { id: 'instruments', cat: 'hold', name: 'Навигационные приборы', icon: 'compass', max: 3, shop: 2, cost: [0.04, 0.07, 0.1], mats: { tools: 5 }, fx: { sight: 0.1, cruise: 0.02 }, text: '+10% обзора и +2% хода на карте' },
};
export const MODULE_LIST = Object.keys(MODULES);

// Носовая фигура: одна на корабль
export const FIGURES = {
  maiden: { id: 'maiden', name: 'Морская дева', text: 'Команда бодрее: мораль растёт быстрее', fx: { lead: 0.6 } },
  lion: { id: 'lion', name: 'Лев', text: 'Враги сдаются охотнее', fx: { fear: 0.5 } },
  dolphin: { id: 'dolphin', name: 'Дельфин', text: '+2% скорости', fx: { vmax: 0.02 } },
  saint: { id: 'saint', name: 'Святой Николай', text: 'Шторм не рвёт паруса', fx: { storm: 1 } },
  neptune: { id: 'neptune', name: 'Нептун', text: '+6% прочности корпуса', fx: { hull: 0.06 } },
  kraken: { id: 'kraken', name: 'Кракен', text: '+10% силы абордажа', fx: { board: 0.1 } },
};
export const figurePrice = (cls) => Math.max(300, Math.round((cls.price * 0.04) / 50) * 50);

// Боезапас и порох: общие для всей эскадры, ставятся в арсеналах столиц
export const TECH = {
  powder: { id: 'powder', name: 'Зернёный порох', icon: 'keg', max: 3, cost: [1500, 6000, 20000], fx: { range: 0.04 }, text: '+4% дальности и скорости ядра' },
  shot: { id: 'shot', name: 'Калиброванные ядра', icon: 'ball', max: 3, cost: [2000, 8000, 26000], fx: { dmg: 0.05 }, text: '+5% урона орудий' },
  cartridge: { id: 'cartridge', name: 'Картузы', icon: 'cannon', max: 2, cost: [3000, 12000], fx: { reload: -0.04 }, text: '−4% перезарядки' },
  fuse: { id: 'fuse', name: 'Надёжные запалы', icon: 'flame', max: 2, cost: [2500, 9000], fx: { blast: 0.25 }, text: '+25% к силе бомб и пороховых бочек' },
};
export const TECH_LIST = Object.keys(TECH);

// Расходники
export const ITEMS = {
  repair: { id: 'repair', name: 'Ремкомплект', icon: 'hammer', price: 140, mats: { timber: 3, iron: 1 }, max: 12, desc: 'Чинит 22% корпуса и 30% парусов прямо в бою.' },
  keg: { id: 'keg', name: 'Пороховая бочка', icon: 'keg', price: 120, mats: { powder: 2 }, max: 12, desc: 'Сбрасывается за корму и взрывается под врагом.' },
};

export const SAIL_COLORS = [
  { id: 'ecru', name: 'Суровое полотно', hex: '#efe4cb', price: 0 },
  { id: 'white', name: 'Белёные', hex: '#ffffff', price: 400 },
  { id: 'red', name: 'Кармин', hex: '#b6352c', price: 900 },
  { id: 'black', name: 'Сажа', hex: '#33303a', price: 1200 },
  { id: 'blue', name: 'Индиго', hex: '#3a66a8', price: 900 },
  { id: 'green', name: 'Бутылочные', hex: '#3d7d5c', price: 900 },
  { id: 'ochre', name: 'Охра', hex: '#d1973a', price: 700 },
  { id: 'rose', name: 'Закатные', hex: '#d98a80', price: 1500 },
];
export const HULL_COLORS = [
  { id: 'oak', name: 'Дуб', hex: '#8a5a34', stripe: '#d9b26a', price: 0 },
  { id: 'dark', name: 'Морёный дуб', hex: '#4b3326', stripe: '#c8a05a', price: 500 },
  { id: 'navy', name: 'Синий борт', hex: '#2f4666', stripe: '#e8dcc0', price: 900 },
  { id: 'crimson', name: 'Красный борт', hex: '#7c2e28', stripe: '#e9cf9a', price: 900 },
  { id: 'nelson', name: 'Шашечный', hex: '#2b2a2c', stripe: '#e2b23c', price: 1400 },
  { id: 'olive', name: 'Оливковый', hex: '#56603c', stripe: '#dfd3ac', price: 900 },
];
