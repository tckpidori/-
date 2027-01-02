// Порты и прочие гавани.
//  kind: capital | colony | factory | pirate | free | cove | village | mission
//  yard — до какого класса (tier) кораблей торгует верфь;  shop — уровень мастерской (0 — нет)
//  prod / need — что здесь дёшево / дорого; остальное из goods — по обычной цене
//  feat — чем гавань знаменита;  disc — скидки (crew, guns, hull, sails, ammo, ships, repair)
//  svc  — особые заведения: bank, arsenal, academy, exchange, hospital, black, fence, dice, chapel, charts, drill
export const PORTS = [
  // — Англия, северо-запад —
  { id: 'gloster', name: 'Порт-Глостер', nation: 'england', kind: 'capital', x: -980, z: -900, r: 150, h: 34, fort: 3, yard: 7,
    prod: ['cloth', 'tools'], need: ['sugar', 'tobacco', 'coffee', 'silk'], goods: 'all', shop: 3, svc: ['arsenal', 'bank'], disc: { ships: 0.08 }, feat: { name: 'Адмиралтейство', text: 'Королевская верфь: корабли на 8% дешевле. Арсенал улучшает порох и ядра всей эскадры.' }, desc: 'Столица английских владений. Здесь пахнет дёгтем, чаем и политикой.' },
  { id: 'kingsbay', name: 'Кингс-Бей', nation: 'england', kind: 'colony', x: -560, z: -1180, r: 115, h: 26, fort: 2, yard: 4,
    prod: ['rum', 'food'], need: ['timber', 'iron', 'cocoa'], goods: ['rum', 'food', 'timber', 'iron', 'cocoa', 'cloth', 'sugar', 'cotton', 'powder', 'tobacco'], shop: 2, svc: ['fence', 'dice'], disc: { crew: 0.3 }, feat: { name: 'Винокурни', text: 'Матросы нанимаются на треть дешевле, и желающих всегда вдвое больше.' }, desc: 'Винокурни дымят день и ночь. Моряки считают это маяком.' },
  { id: 'rockharbor', name: 'Рок-Харбор', nation: 'england', kind: 'colony', x: -1270, z: -400, r: 105, h: 44, fort: 2, yard: 3,
    prod: ['iron', 'powder'], need: ['food', 'rum', 'spice'], goods: ['iron', 'powder', 'food', 'rum', 'spice', 'tools', 'timber', 'weapons', 'cloth'], shop: 2, svc: ['fence'], disc: { guns: 0.2 }, feat: { name: 'Литейный двор', text: 'Орудия любого калибра на 20% дешевле.' }, desc: 'Рудники, скалы и хмурые люди.' },
  // — Франция, северо-восток —
  { id: 'louaret', name: 'Порт-Луаре', nation: 'france', kind: 'capital', x: 960, z: -960, r: 150, h: 30, fort: 3, yard: 7,
    prod: ['weapons', 'cloth'], need: ['coffee', 'cocoa', 'sugar', 'silver'], goods: 'all', shop: 3, svc: ['arsenal', 'bank', 'academy'], feat: { name: 'Морская академия', text: 'Здесь за плату учат офицеров, и в таверне сидят лучшие из них.' }, desc: 'Балы, дуэли и лучшие оружейники архипелага.' },
  { id: 'stlucien', name: 'Сен-Люсьен', nation: 'france', kind: 'colony', x: 1290, z: -500, r: 110, h: 28, fort: 2, yard: 4,
    prod: ['tobacco', 'food'], need: ['tools', 'cotton', 'rum'], goods: ['tobacco', 'food', 'tools', 'cotton', 'rum', 'sugar', 'timber', 'cloth', 'powder', 'silk'], shop: 2, svc: ['fence', 'hospital'], feat: { name: 'Госпиталь', text: 'Сёстры милосердия ставят раненых на ноги за день.' }, desc: 'Виноградники, которых здесь отродясь не было, и табак, который есть.' },
  { id: 'capvert', name: 'Кап-Вер', nation: 'france', kind: 'colony', x: 480, z: -1210, r: 105, h: 38, fort: 2, yard: 3,
    prod: ['timber', 'cotton'], need: ['iron', 'powder', 'coffee'], goods: ['timber', 'cotton', 'iron', 'powder', 'coffee', 'food', 'rum', 'tools', 'weapons'], shop: 2, svc: ['fence'], disc: { hull: 0.2 }, feat: { name: 'Корабельный лес', text: 'Улучшения корпуса на 20% дешевле.' }, desc: 'Последняя гавань перед северной пустотой.' },
  // — Испания, юго-восток —
  { id: 'esteban', name: 'Сан-Эстебан', nation: 'spain', kind: 'capital', x: 1000, z: 920, r: 155, h: 32, fort: 3, yard: 7,
    prod: ['silver', 'weapons'], need: ['silk', 'cloth', 'tools', 'rum'], goods: 'all', shop: 3, svc: ['arsenal', 'bank'], disc: { bank: 0.5 }, feat: { name: 'Казначейство', text: 'Банк даёт вдвое больший процент по вкладам. Отсюда уходит серебряный караван.' }, desc: 'Сюда стекается серебро. Отсюда оно уходит в Мадрид, если повезёт.' },
  { id: 'dorado', name: 'Пуэрто-Дорадо', nation: 'spain', kind: 'colony', x: 1310, z: 400, r: 110, h: 36, fort: 2, yard: 4,
    prod: ['silver', 'cocoa'], need: ['food', 'iron', 'powder', 'weapons'], goods: ['silver', 'cocoa', 'food', 'iron', 'powder', 'weapons', 'tools', 'cloth', 'timber'], shop: 2, svc: ['fence', 'dice'], feat: { name: 'Игорный дом', text: 'Кости, карты и ставки, от которых седеют.' }, desc: 'Город золотой лихорадки. Золота нет, лихорадка есть.' },
  { id: 'esperanza', name: 'Ла-Эсперанса', nation: 'spain', kind: 'colony', x: 540, z: 1210, r: 105, h: 24, fort: 2, yard: 3,
    prod: ['sugar', 'tobacco'], need: ['cloth', 'timber', 'weapons'], goods: ['sugar', 'tobacco', 'cloth', 'timber', 'weapons', 'food', 'rum', 'cotton', 'spice'], shop: 2, svc: ['chapel', 'hospital'], feat: { name: 'Миссия Сан-Игнасио', text: 'Святые отцы благословят команду и вылечат раненых.' }, desc: 'Миссия, плантации и очень внимательный комендант.' },
  // — Голландия, юго-запад —
  { id: 'willemsburg', name: 'Виллемсбург', nation: 'holland', kind: 'capital', x: -970, z: 960, r: 150, h: 20, fort: 3, yard: 7,
    prod: ['tools', 'spice'], need: ['silver', 'timber', 'cotton', 'cocoa'], goods: 'all', shop: 3, svc: ['arsenal', 'bank', 'exchange'], feat: { name: 'Биржа', text: 'На бирже знают цены во всех портах, где вы бывали, на сегодняшний день.' }, desc: 'Биржа, склады, ветряки. Здесь продаётся всё, включая погоду.' },
  { id: 'oranjebay', name: 'Оранжебай', nation: 'holland', kind: 'colony', x: -1300, z: 480, r: 110, h: 22, fort: 2, yard: 4,
    prod: ['cloth', 'food'], need: ['sugar', 'iron', 'tobacco'], goods: ['cloth', 'food', 'sugar', 'iron', 'tobacco', 'rum', 'timber', 'spice', 'coffee'], shop: 2, svc: ['fence'], disc: { sails: 0.2 }, feat: { name: 'Парусные мастерские', text: 'Улучшения парусов и рангоута на 20% дешевле.' }, desc: 'Аккуратные домики, аккуратные пушки.' },
  { id: 'nieuwhoorn', name: 'Ньив-Хорн', nation: 'holland', kind: 'colony', x: -480, z: 1240, r: 105, h: 22, fort: 2, yard: 3,
    prod: ['powder', 'timber'], need: ['coffee', 'rum', 'tools'], goods: ['powder', 'timber', 'coffee', 'rum', 'tools', 'food', 'cotton', 'iron', 'silk'], shop: 2, svc: ['fence'], disc: { ammo: 0.3 }, feat: { name: 'Пороховые мельницы', text: 'Особые снаряды на 30% дешевле.' }, desc: 'Верфи, лесопилки и сыр, который берут в бой вместо ядер.' },
  // — Береговое братство —
  { id: 'turtle', name: 'Черепаший Грот', nation: 'pirates', kind: 'pirate', x: 130, z: -130, r: 120, h: 42, fort: 2, yard: 5,
    prod: ['rum', 'weapons'], need: ['powder', 'food', 'silk', 'spice'], goods: ['rum', 'weapons', 'powder', 'food', 'silk', 'spice', 'tobacco', 'silver', 'sugar', 'cloth'], shop: 2, svc: ['black', 'dice'], feat: { name: 'Чёрный рынок', text: 'Здесь продают и покупают то, за что в колониях вешают.' }, desc: 'Вольная гавань. Вопросов не задают, ответы продают.' },
  { id: 'gallows', name: 'Бухта Висельника', nation: 'pirates', kind: 'pirate', x: 90, z: 690, r: 100, h: 36, fort: 2, yard: 4,
    prod: ['powder', 'rum'], need: ['cloth', 'timber', 'cocoa'], goods: ['powder', 'rum', 'cloth', 'timber', 'cocoa', 'weapons', 'coffee', 'silver', 'food'], shop: 2, svc: ['black', 'dice', 'drill'], feat: { name: 'Абордажная школа', text: 'Старые головорезы за плату натаскают вашу команду.' }, desc: 'Название дали последние, кто пытался навести тут порядок.' },
  // — Вольные фактории: можно основать своё представительство —
  { id: 'f_sugar', name: 'Сахарный Берег', nation: 'traders', kind: 'factory', x: -620, z: -610, r: 85, h: 16, fort: 0, yard: 0, own: { good: 'sugar', cost: 6000, rate: 27 },
    prod: ['sugar', 'rum'], need: ['food', 'tools'], goods: ['sugar', 'rum', 'food', 'tools', 'timber'], shop: 0, desc: 'Тростник до горизонта и пресс, который скрипит на весь остров.' },
  { id: 'f_timber', name: 'Лесная Гавань', nation: 'traders', kind: 'factory', x: 20, z: -760, r: 95, h: 26, fort: 0, yard: 2, own: { good: 'timber', cost: 5000, rate: 29 },
    prod: ['timber', 'food'], need: ['iron', 'rum'], goods: ['timber', 'food', 'iron', 'rum', 'tools', 'cotton'], shop: 1, desc: 'Корабельная сосна. Половина флотов мира началась здесь.' },
  { id: 'f_coffee', name: 'Кофейная Гавань', nation: 'traders', kind: 'factory', x: 610, z: -600, r: 90, h: 34, fort: 0, yard: 0, own: { good: 'coffee', cost: 14000, rate: 22 },
    prod: ['coffee', 'cocoa'], need: ['food', 'cloth', 'tools'], goods: ['coffee', 'cocoa', 'food', 'cloth', 'tools'], shop: 0, desc: 'Здесь никто не спит. Совсем.' },
  { id: 'f_tobacco', name: 'Табачный Мыс', nation: 'traders', kind: 'factory', x: -690, z: 150, r: 88, h: 18, fort: 0, yard: 0, own: { good: 'tobacco', cost: 11000, rate: 22 },
    prod: ['tobacco', 'cotton'], need: ['rum', 'food', 'cloth'], goods: ['tobacco', 'cotton', 'rum', 'food', 'cloth'], shop: 0, desc: 'Дым без огня.' },
  { id: 'f_iron', name: 'Железный Утёс', nation: 'traders', kind: 'factory', x: 740, z: 130, r: 84, h: 52, fort: 0, yard: 2, own: { good: 'iron', cost: 9000, rate: 24 },
    prod: ['iron', 'tools'], need: ['food', 'timber', 'rum'], goods: ['iron', 'tools', 'food', 'timber', 'rum', 'powder'], shop: 1, desc: 'Кузницы слышно раньше, чем видно остров.' },
  { id: 'f_cotton', name: 'Хлопковая Коса', nation: 'traders', kind: 'factory', x: -480, z: 720, r: 86, h: 12, fort: 0, yard: 0, own: { good: 'cotton', cost: 7500, rate: 25 },
    prod: ['cotton', 'sugar'], need: ['tools', 'food'], goods: ['cotton', 'sugar', 'tools', 'food', 'cloth'], shop: 0, desc: 'Белые поля. Издали кажется, что выпал снег.' },
  { id: 'f_spice', name: 'Пряный Остров', nation: 'traders', kind: 'factory', x: 590, z: 640, r: 86, h: 30, fort: 0, yard: 0, own: { good: 'spice', cost: 26000, rate: 21 },
    prod: ['spice', 'silk'], need: ['weapons', 'food', 'tools'], goods: ['spice', 'silk', 'weapons', 'food', 'tools'], shop: 0, desc: 'Перец, корица и очень дорогая тишина.' },
  { id: 'f_silver', name: 'Серебряная Копь', nation: 'traders', kind: 'factory', x: 30, z: 1440, r: 82, h: 48, fort: 0, yard: 0, own: { good: 'silver', cost: 42000, rate: 16 },
    prod: ['silver', 'iron'], need: ['food', 'powder', 'tools'], goods: ['silver', 'iron', 'food', 'powder', 'tools'], shop: 0, desc: 'Край карты. Шахтёры пьют, но не говорят, за что.' },
  // — Вольный город —
  { id: 'portofranco', name: 'Порто-Франко', nation: 'traders', kind: 'free', x: -330, z: -250, r: 120, h: 24, fort: 2, yard: 4, yardAll: true, shop: 3, svc: ['bank', 'exchange'], disc: { tariff: 1 },
    prod: [], need: [], goods: 'all', feat: { name: 'Вольная гавань', text: 'Ни пошлин, ни флагов. Верфь продаёт корабли всех держав до 4-го класса.' }, desc: 'Город, который никому не принадлежит и всем должен.' },
  // — Бухты контрабандистов: на карте не видны, пока не подойдёшь вплотную или не узнаешь в таверне —
  { id: 'cove_whisper', name: 'Бухта Шёпота', nation: 'pirates', kind: 'cove', x: 360, z: 270, r: 72, h: 30, fort: 0, yard: 0, shop: 1, hidden: true, svc: ['black'], disc: { repair: 0.3 },
    prod: ['contraband'], need: ['food', 'powder'], goods: ['contraband', 'rum', 'powder', 'weapons', 'food'], feat: { name: 'Перевалочная база', text: 'Контрабанда из первых рук и дешёвый ремонт без вопросов.' }, desc: 'Два сарая, причал и очень много бочек без клейма.' },
  { id: 'cove_rot', name: 'Гнилая Отмель', nation: 'pirates', kind: 'cove', x: -1440, z: -1340, r: 70, h: 18, fort: 0, yard: 0, shop: 1, hidden: true, svc: ['black'], disc: { repair: 0.3 },
    prod: ['contraband'], need: ['food', 'weapons'], goods: ['contraband', 'rum', 'tobacco', 'weapons', 'food'], feat: { name: 'Перевалочная база', text: 'Контрабанда из первых рук и дешёвый ремонт без вопросов.' }, desc: 'Сюда заходят ночью и уходят до рассвета.' },
  // — Рыбацкие деревни —
  { id: 'v_north', name: 'Рыбачья Слобода', nation: 'traders', kind: 'village', x: -220, z: -1450, r: 76, h: 14, fort: 0, yard: 1, shop: 0, disc: { crew: 0.4 },
    prod: ['food'], need: ['rum', 'cloth', 'tools'], goods: ['food', 'rum', 'timber', 'cloth', 'tools'], feat: { name: 'Рыбацкая артель', text: 'Провизия за бесценок, матросы на 40% дешевле.' }, desc: 'Сети сохнут на каждом заборе. Пахнет соответственно.' },
  { id: 'v_west', name: 'Тихая Заводь', nation: 'traders', kind: 'village', x: -1480, z: 60, r: 72, h: 12, fort: 0, yard: 1, shop: 0, disc: { crew: 0.4 },
    prod: ['food'], need: ['rum', 'iron'], goods: ['food', 'sugar', 'cotton', 'rum', 'iron'], feat: { name: 'Рыбацкая артель', text: 'Провизия за бесценок, матросы на 40% дешевле.' }, desc: 'Здесь ничего не происходит, и местные этим гордятся.' },
  // — Миссия —
  { id: 'mission', name: 'Миссия Санта-Клара', nation: 'traders', kind: 'mission', x: 1480, z: -20, r: 76, h: 40, fort: 0, yard: 0, shop: 0, svc: ['chapel', 'hospital', 'charts'],
    prod: ['rum'], need: ['food', 'cloth'], goods: ['food', 'rum', 'cloth', 'coffee'], feat: { name: 'Монастырская лоция', text: 'Монахи веками рисуют карты. За пожертвование поделятся.' }, desc: 'Колокол слышно за три мили. Ликёр — за пять.' },
];
export const PORT_BY_ID = Object.fromEntries(PORTS.map((p) => [p.id, p]));

// Логово главного злодея: скрыто на карте до конца сюжетной линии.
export const LAIR = { id: 'lair', name: 'Остров Чёрного Валета', x: 1430, z: 1430, r: 110, h: 60 };
export const KIND_NAMES = { capital: 'Столица', colony: 'Колония', factory: 'Фактория', pirate: 'Вольная гавань', free: 'Вольный город', cove: 'Бухта контрабандистов', village: 'Рыбацкая деревня', mission: 'Миссия' };
export const SVC_NAMES = { bank: 'Банк', arsenal: 'Арсенал', academy: 'Академия', exchange: 'Биржа', hospital: 'Госпиталь', black: 'Чёрный рынок', fence: 'Скупщик', dice: 'Игра в кости', chapel: 'Часовня', charts: 'Лоции', drill: 'Школа' };
const has = (p, k) => !!p.svc && p.svc.includes(k);
export const servicesOf = (p) => ({
  market: true,
  shipyard: p.yard > 0,
  workshop: p.shop > 0,
  tavern: p.kind !== 'factory' && p.kind !== 'mission',
  governor: p.kind === 'capital' || p.kind === 'colony' || p.kind === 'pirate' || p.kind === 'free',
  factory: p.kind === 'factory',
  bank: has(p, 'bank'), arsenal: has(p, 'arsenal'), academy: has(p, 'academy'), exchange: has(p, 'exchange'), hospital: has(p, 'hospital'),
  black: has(p, 'black'), fence: has(p, 'fence'), dice: has(p, 'dice'), chapel: has(p, 'chapel'), charts: has(p, 'charts'), drill: has(p, 'drill'),
});
