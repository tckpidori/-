// Порты и фактории. kind: capital | colony | factory | pirate
//  services: market, shipyard, workshop, tavern, governor
//  yard — до какого класса (tier) кораблей торгует верфь
//  prod / need — что здесь дёшево / дорого; остальное из goods — по обычной цене
export const PORTS = [
  // — Англия, северо-запад —
  { id: 'gloster', name: 'Порт-Глостер', nation: 'england', kind: 'capital', x: -980, z: -900, r: 150, h: 34, fort: 3, yard: 7,
    prod: ['cloth', 'tools'], need: ['sugar', 'tobacco', 'coffee', 'silk'], goods: 'all', desc: 'Столица английских владений. Здесь пахнет дёгтем, чаем и политикой.' },
  { id: 'kingsbay', name: 'Кингс-Бей', nation: 'england', kind: 'colony', x: -560, z: -1180, r: 115, h: 26, fort: 2, yard: 4,
    prod: ['rum', 'food'], need: ['timber', 'iron', 'cocoa'], goods: ['rum', 'food', 'timber', 'iron', 'cocoa', 'cloth', 'sugar', 'cotton', 'powder', 'tobacco'], desc: 'Винокурни дымят день и ночь. Моряки считают это маяком.' },
  { id: 'rockharbor', name: 'Рок-Харбор', nation: 'england', kind: 'colony', x: -1270, z: -400, r: 105, h: 44, fort: 2, yard: 3,
    prod: ['iron', 'powder'], need: ['food', 'rum', 'spice'], goods: ['iron', 'powder', 'food', 'rum', 'spice', 'tools', 'timber', 'weapons', 'cloth'], desc: 'Рудники, скалы и хмурые люди.' },
  // — Франция, северо-восток —
  { id: 'louaret', name: 'Порт-Луаре', nation: 'france', kind: 'capital', x: 960, z: -960, r: 150, h: 30, fort: 3, yard: 7,
    prod: ['weapons', 'cloth'], need: ['coffee', 'cocoa', 'sugar', 'silver'], goods: 'all', desc: 'Балы, дуэли и лучшие оружейники архипелага.' },
  { id: 'stlucien', name: 'Сен-Люсьен', nation: 'france', kind: 'colony', x: 1290, z: -500, r: 110, h: 28, fort: 2, yard: 4,
    prod: ['tobacco', 'food'], need: ['tools', 'cotton', 'rum'], goods: ['tobacco', 'food', 'tools', 'cotton', 'rum', 'sugar', 'timber', 'cloth', 'powder', 'silk'], desc: 'Виноградники, которых здесь отродясь не было, и табак, который есть.' },
  { id: 'capvert', name: 'Кап-Вер', nation: 'france', kind: 'colony', x: 480, z: -1210, r: 105, h: 38, fort: 2, yard: 3,
    prod: ['timber', 'cotton'], need: ['iron', 'powder', 'coffee'], goods: ['timber', 'cotton', 'iron', 'powder', 'coffee', 'food', 'rum', 'tools', 'weapons'], desc: 'Последняя гавань перед северной пустотой.' },
  // — Испания, юго-восток —
  { id: 'esteban', name: 'Сан-Эстебан', nation: 'spain', kind: 'capital', x: 1000, z: 920, r: 155, h: 32, fort: 3, yard: 7,
    prod: ['silver', 'weapons'], need: ['silk', 'cloth', 'tools', 'rum'], goods: 'all', desc: 'Сюда стекается серебро. Отсюда оно уходит в Мадрид, если повезёт.' },
  { id: 'dorado', name: 'Пуэрто-Дорадо', nation: 'spain', kind: 'colony', x: 1310, z: 400, r: 110, h: 36, fort: 2, yard: 4,
    prod: ['silver', 'cocoa'], need: ['food', 'iron', 'powder', 'weapons'], goods: ['silver', 'cocoa', 'food', 'iron', 'powder', 'weapons', 'tools', 'cloth', 'timber'], desc: 'Город золотой лихорадки. Золота нет, лихорадка есть.' },
  { id: 'esperanza', name: 'Ла-Эсперанса', nation: 'spain', kind: 'colony', x: 540, z: 1210, r: 105, h: 24, fort: 2, yard: 3,
    prod: ['sugar', 'tobacco'], need: ['cloth', 'timber', 'weapons'], goods: ['sugar', 'tobacco', 'cloth', 'timber', 'weapons', 'food', 'rum', 'cotton', 'spice'], desc: 'Миссия, плантации и очень внимательный комендант.' },
  // — Голландия, юго-запад —
  { id: 'willemsburg', name: 'Виллемсбург', nation: 'holland', kind: 'capital', x: -970, z: 960, r: 150, h: 20, fort: 3, yard: 7,
    prod: ['tools', 'spice'], need: ['silver', 'timber', 'cotton', 'cocoa'], goods: 'all', desc: 'Биржа, склады, ветряки. Здесь продаётся всё, включая погоду.' },
  { id: 'oranjebay', name: 'Оранжебай', nation: 'holland', kind: 'colony', x: -1300, z: 480, r: 110, h: 22, fort: 2, yard: 4,
    prod: ['cloth', 'food'], need: ['sugar', 'iron', 'tobacco'], goods: ['cloth', 'food', 'sugar', 'iron', 'tobacco', 'rum', 'timber', 'spice', 'coffee'], desc: 'Аккуратные домики, аккуратные пушки.' },
  { id: 'nieuwhoorn', name: 'Ньив-Хорн', nation: 'holland', kind: 'colony', x: -480, z: 1240, r: 105, h: 22, fort: 2, yard: 3,
    prod: ['powder', 'timber'], need: ['coffee', 'rum', 'tools'], goods: ['powder', 'timber', 'coffee', 'rum', 'tools', 'food', 'cotton', 'iron', 'silk'], desc: 'Верфи, лесопилки и сыр, который берут в бой вместо ядер.' },
  // — Береговое братство —
  { id: 'turtle', name: 'Черепаший Грот', nation: 'pirates', kind: 'pirate', x: 130, z: -130, r: 120, h: 42, fort: 2, yard: 5,
    prod: ['rum', 'weapons'], need: ['powder', 'food', 'silk', 'spice'], goods: ['rum', 'weapons', 'powder', 'food', 'silk', 'spice', 'tobacco', 'silver', 'sugar', 'cloth'], desc: 'Вольная гавань. Вопросов не задают, ответы продают.' },
  { id: 'gallows', name: 'Бухта Висельника', nation: 'pirates', kind: 'pirate', x: 90, z: 690, r: 100, h: 36, fort: 2, yard: 4,
    prod: ['powder', 'rum'], need: ['cloth', 'timber', 'cocoa'], goods: ['powder', 'rum', 'cloth', 'timber', 'cocoa', 'weapons', 'coffee', 'silver', 'food'], desc: 'Название дали последние, кто пытался навести тут порядок.' },
  // — Вольные фактории: можно основать своё представительство —
  { id: 'f_sugar', name: 'Сахарный Берег', nation: 'traders', kind: 'factory', x: -620, z: -610, r: 85, h: 16, fort: 0, yard: 0, own: { good: 'sugar', cost: 6000, rate: 27 },
    prod: ['sugar', 'rum'], need: ['food', 'tools'], goods: ['sugar', 'rum', 'food', 'tools', 'timber'], desc: 'Тростник до горизонта и пресс, который скрипит на весь остров.' },
  { id: 'f_timber', name: 'Лесная Гавань', nation: 'traders', kind: 'factory', x: 20, z: -760, r: 95, h: 26, fort: 0, yard: 2, own: { good: 'timber', cost: 5000, rate: 29 },
    prod: ['timber', 'food'], need: ['iron', 'rum'], goods: ['timber', 'food', 'iron', 'rum', 'tools', 'cotton'], desc: 'Корабельная сосна. Половина флотов мира началась здесь.' },
  { id: 'f_coffee', name: 'Кофейная Гавань', nation: 'traders', kind: 'factory', x: 610, z: -600, r: 90, h: 34, fort: 0, yard: 0, own: { good: 'coffee', cost: 14000, rate: 22 },
    prod: ['coffee', 'cocoa'], need: ['food', 'cloth', 'tools'], goods: ['coffee', 'cocoa', 'food', 'cloth', 'tools'], desc: 'Здесь никто не спит. Совсем.' },
  { id: 'f_tobacco', name: 'Табачный Мыс', nation: 'traders', kind: 'factory', x: -690, z: 150, r: 88, h: 18, fort: 0, yard: 0, own: { good: 'tobacco', cost: 11000, rate: 22 },
    prod: ['tobacco', 'cotton'], need: ['rum', 'food', 'cloth'], goods: ['tobacco', 'cotton', 'rum', 'food', 'cloth'], desc: 'Дым без огня.' },
  { id: 'f_iron', name: 'Железный Утёс', nation: 'traders', kind: 'factory', x: 740, z: 130, r: 84, h: 52, fort: 0, yard: 2, own: { good: 'iron', cost: 9000, rate: 24 },
    prod: ['iron', 'tools'], need: ['food', 'timber', 'rum'], goods: ['iron', 'tools', 'food', 'timber', 'rum', 'powder'], desc: 'Кузницы слышно раньше, чем видно остров.' },
  { id: 'f_cotton', name: 'Хлопковая Коса', nation: 'traders', kind: 'factory', x: -480, z: 720, r: 86, h: 12, fort: 0, yard: 0, own: { good: 'cotton', cost: 7500, rate: 25 },
    prod: ['cotton', 'sugar'], need: ['tools', 'food'], goods: ['cotton', 'sugar', 'tools', 'food', 'cloth'], desc: 'Белые поля. Издали кажется, что выпал снег.' },
  { id: 'f_spice', name: 'Пряный Остров', nation: 'traders', kind: 'factory', x: 590, z: 640, r: 86, h: 30, fort: 0, yard: 0, own: { good: 'spice', cost: 26000, rate: 21 },
    prod: ['spice', 'silk'], need: ['weapons', 'food', 'tools'], goods: ['spice', 'silk', 'weapons', 'food', 'tools'], desc: 'Перец, корица и очень дорогая тишина.' },
  { id: 'f_silver', name: 'Серебряная Копь', nation: 'traders', kind: 'factory', x: 30, z: 1440, r: 82, h: 48, fort: 0, yard: 0, own: { good: 'silver', cost: 42000, rate: 16 },
    prod: ['silver', 'iron'], need: ['food', 'powder', 'tools'], goods: ['silver', 'iron', 'food', 'powder', 'tools'], desc: 'Край карты. Шахтёры пьют, но не говорят, за что.' },
];
export const PORT_BY_ID = Object.fromEntries(PORTS.map((p) => [p.id, p]));

// Логово главного злодея: скрыто на карте до конца сюжетной линии.
export const LAIR = { id: 'lair', name: 'Остров Чёрного Валета', x: 1430, z: 1430, r: 110, h: 60 };
export const KIND_NAMES = { capital: 'Столица', colony: 'Колония', factory: 'Фактория', pirate: 'Вольная гавань' };
export const servicesOf = (p) => ({
  market: true,
  shipyard: p.yard > 0,
  workshop: p.kind !== 'factory' || p.yard > 0,
  tavern: p.kind !== 'factory',
  governor: p.kind === 'capital' || p.kind === 'colony' || p.kind === 'pirate',
  factory: p.kind === 'factory',
});
