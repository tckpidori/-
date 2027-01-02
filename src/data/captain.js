// Офицеры, таланты капитана, реликвии.
const pc = (v) => (Math.round(v * 10) / 10).toLocaleString('ru');

// Офицеры — люди со специальностью, уровнем 1–5 и характером. В штабе флагмана действует лучший
// по каждой специальности (эффект на всю эскадру). Любого можно поставить капитаном другого корабля:
// тогда его умение работает только там, вполсилы, зато корабль воюет умнее.
//  fx — эффект одного уровня;  text(e) — описание для «действующего уровня» e (уровень × характер)
export const OFFICERS = {
  navigator: { id: 'navigator', name: 'Штурман', icon: 'compass', fx: { vmax: 0.02, cruise: 0.03, upwind: 0.05, sight: 0.05 }, text: (e) => `+${pc(2 * e)}% скорости в бою, +${pc(3 * e)}% хода на карте, дальше обзор` },
  gunner: { id: 'gunner', name: 'Канонир', icon: 'cannon', fx: { reload: -0.04, spread: -0.06 }, text: (e) => `−${pc(4 * e)}% перезарядки, −${pc(6 * e)}% разброса` },
  bosun: { id: 'bosun', name: 'Боцман', icon: 'sabre', fx: { board: 0.08, rig: 0.12, drillK: 0.2 }, text: (e) => `+${pc(8 * e)}% силы абордажа, проворнее паруса, выучка растёт быстрее` },
  carpenter: { id: 'carpenter', name: 'Плотник', icon: 'hammer', fx: { repair: 0.1, regen: 0.6 }, text: (e) => `Чинит корабли в море и в бою, +${pc(10 * e)}% к ремонту` },
  purser: { id: 'purser', name: 'Казначей', icon: 'coin', fx: { trade: 0.01, wage: -0.04 }, text: (e) => `Наценка рынков −${pc(e)}%, жалованье −${pc(4 * e)}%` },
  surgeon: { id: 'surgeon', name: 'Врач', icon: 'heart', fx: { crewSave: 0.08, heal: 0.1 }, text: (e) => `−${pc(8 * e)}% потерь, каждый десятый раненый возвращается в строй за день (×${pc(e)})` },
  mate: { id: 'mate', name: 'Старший помощник', icon: 'helm', fx: { lead: 0.5, fear: 0.12 }, text: (e) => `Команда довольнее (+${pc(5 * e)} к настрою), враги сдаются охотнее` },
  cook: { id: 'cook', name: 'Кок', icon: 'mug', fx: { food: -0.07, lead: 0.25 }, text: (e) => `−${pc(7 * e)}% расхода провизии, настрой команды выше` },
};
export const OFFICER_LIST = Object.keys(OFFICERS);
export const OFFICER_MAX = 5;
export const OFFICER_COST = [0, 700, 2000, 5000, 11000, 24000]; // найм по уровню
export const OFFICER_WAGE = [0, 3, 6, 11, 18, 28];              // жалованье в сутки
export const OFFICER_XP = [0, 140, 380, 800, 1600];             // опыт для перехода с уровня i на i+1
// Характер: k — множитель умения, wage — жалованья, xp — роста, cost — цены найма
export const TRAITS = {
  steady: { id: 'steady', name: 'Надёжный', text: 'Без особенностей', k: 1, wage: 1, xp: 1, cost: 1 },
  veteran: { id: 'veteran', name: 'Ветеран', text: 'Умение на 20% сильнее, жалованье на 30% выше', k: 1.2, wage: 1.3, xp: 0.8, cost: 1.35 },
  gifted: { id: 'gifted', name: 'Самородок', text: 'Учится вдвое быстрее', k: 1, wage: 1, xp: 2, cost: 1.25 },
  thrifty: { id: 'thrifty', name: 'Бессребреник', text: 'Жалованье на 40% ниже', k: 1, wage: 0.6, xp: 1, cost: 1.1 },
  drunk: { id: 'drunk', name: 'Пьяница', text: 'Умение на 15% слабее, зато дёшев', k: 0.85, wage: 0.7, xp: 0.8, cost: 0.55 },
  beloved: { id: 'beloved', name: 'Любимец команды', text: 'Настрой команды выше', k: 1, wage: 1.1, xp: 1, cost: 1.2, fx: { lead: 0.4 } },
  stern: { id: 'stern', name: 'Служака', text: 'Выучка растёт быстрее, настрой ниже', k: 1.05, wage: 1, xp: 1, cost: 1.1, fx: { drillK: 0.4, lead: -0.25 } },
};
export const TRAIT_WEIGHTS = [['steady', 5], ['veteran', 1.4], ['gifted', 1.2], ['thrifty', 1.2], ['drunk', 1.6], ['beloved', 1.1], ['stern', 1.1]];
export const OFFICER_NAMES = ['Марта Клювовски', 'Старый Йост', 'Бенедикт Грош', 'Тихая Сью', 'Амадеу Рейс', 'Ингрид Соль', 'Пако Три Пальца', 'Мбеки', 'Отец Клод', 'Дора Флинт', 'Гвидо Ламберти', 'Эрна Штиль', 'Каэтано', 'Юнга Пирс', 'Лазарь Пробка', 'Мойра Финн', 'Хасан аль-Бахри', 'Вероника Дрейк',
  'Якоб Рёмер', 'Селеста Бриз', 'Одноухий Пит', 'Тереза Морено', 'Ларс Свенсон', 'Ясмин Карим', 'Фома Зуев', 'Колетт Арно', 'Брам Стоккер', 'Нуно Алвеш', 'Агнесса Крой', 'Джим Полборта', 'Эстер Ванг', 'Томас Лагерь', 'Рыжий Финнеган', 'Ана Лусия'];

// Таланты капитана: четыре ветки по пять ступеней. Ступень открывается, если взяты все предыдущие в ветке.
export const PERKS = {
  sea: {
    name: 'Мореход', icon: 'helm', list: [
      { id: 'sea1', name: 'Чувство ветра', text: '+5% скорости', fx: { vmax: 0.05 } },
      { id: 'sea2', name: 'Твёрдая рука', text: '+12% поворотливости', fx: { turn: 0.12 } },
      { id: 'sea3', name: 'Лоция', text: 'Обзор на карте +30%, мели наносят вдвое меньше урона', fx: { ground: -0.5, sight: 0.3 } },
      { id: 'sea4', name: 'Круто к ветру', text: '+25% хода против ветра', fx: { upwind: 0.25 } },
      { id: 'sea5', name: 'Адмиральский вымпел', text: 'Ещё один корабль в эскадре', fx: { squad: 1 } },
    ],
  },
  war: {
    name: 'Пушкарь', icon: 'cannon', list: [
      { id: 'war1', name: 'Сухой порох', text: '−8% перезарядки', fx: { reload: -0.08 } },
      { id: 'war2', name: 'Верный глаз', text: '−20% разброса', fx: { spread: -0.2 } },
      { id: 'war3', name: 'Абордажная школа', text: '+20% силы абордажа', fx: { board: 0.2 } },
      { id: 'war4', name: 'Двойной заряд', text: '+10% урона орудий', fx: { dmg: 0.1 } },
      { id: 'war5', name: 'Гроза морей', text: 'Враги сдаются вдвое охотнее', fx: { fear: 1 } },
    ],
  },
  gold: {
    name: 'Негоциант', icon: 'coin', list: [
      { id: 'gold1', name: 'Торг уместен', text: 'Наценка рынков ниже на 2%', fx: { trade: 0.02 } },
      { id: 'gold2', name: 'Плотная укладка', text: '+15% вместимости трюма', fx: { cargo: 0.15 } },
      { id: 'gold3', name: 'Своя рука в порту', text: 'Улучшения и ремонт на 12% дешевле', fx: { yard: 0.12 } },
      { id: 'gold4', name: 'Управляющий', text: 'Фактории дают на 40% больше', fx: { factory: 0.4 } },
      { id: 'gold5', name: 'Торговый дом', text: 'Наценка рынков ниже ещё на 3%', fx: { trade: 0.03 } },
    ],
  },
  lead: {
    name: 'Командир', icon: 'crew', list: [
      { id: 'lead1', name: 'Справедливая доля', text: 'Настрой команды заметно выше', fx: { lead: 1 } },
      { id: 'lead2', name: 'Строевая подготовка', text: 'Выучка команды растёт вдвое быстрее', fx: { drillK: 1 } },
      { id: 'lead3', name: 'Свой человек', text: 'Жалованье матросам на 20% меньше', fx: { wage: -0.2 } },
      { id: 'lead4', name: 'Наставник', text: 'Офицеры набираются опыта вдвое быстрее', fx: { offXp: 1 } },
      { id: 'lead5', name: 'Флагман', text: 'Ещё один корабль в эскадре', fx: { squad: 1 } },
    ],
  },
};
export const PERK_BY_ID = {};
for (const b of Object.values(PERKS)) for (const p of b.list) PERK_BY_ID[p.id] = p;
export const MAX_LEVEL = 24;
export const xpForLevel = (l) => Math.round(200 * Math.pow(l, 1.35)); // опыт для перехода l → l+1

// Реликвии: находятся в кладах и у легендарных капитанов. Надеть можно две.
export const RELICS = {
  mary_wheel: { id: 'mary_wheel', name: 'Штурвал «Красотки»', text: '+15% поворотливости, +4% скорости', fx: { turn: 0.15, vmax: 0.04 } },
  hook_ladle: { id: 'hook_ladle', name: 'Крюк канонира', text: '−14% перезарядки', fx: { reload: -0.14 } },
  sancho_eye: { id: 'sancho_eye', name: 'Стеклянный глаз Санчеса', text: '−25% разброса, +10% дальности', fx: { spread: -0.25, range: 0.1 } },
  valet_flag: { id: 'valet_flag', name: 'Вымпел Валета', text: '+14% урона, враги сдаются охотнее', fx: { dmg: 0.14, fear: 1 } },
  st_elmo: { id: 'st_elmo', name: 'Фонарь святого Эльма', text: 'Шторм не рвёт паруса, +6% скорости', fx: { vmax: 0.06, storm: 1 } },
  iron_nail: { id: 'iron_nail', name: 'Гвоздь из ковчега', text: '+14% прочности корпуса', fx: { hull: 0.14 } },
  merchant_scale: { id: 'merchant_scale', name: 'Весы левантийца', text: 'Наценка рынков ниже на 2%', fx: { trade: 0.02 } },
  siren_comb: { id: 'siren_comb', name: 'Гребень сирены', text: '+18% силы абордажа, −15% потерь команды', fx: { board: 0.18, crewSave: 0.15 } },
  old_log: { id: 'old_log', name: 'Судовой журнал Магеллана', text: '+8% хода на карте, обзор +20%', fx: { cruise: 0.08, sight: 0.2 } },
  gold_whistle: { id: 'gold_whistle', name: 'Золотая боцманская дудка', text: 'Настрой команды выше, жалованье −10%', fx: { lead: 0.8, wage: -0.1 } },
};
export const RELIC_TREASURE = ['st_elmo', 'iron_nail', 'merchant_scale', 'siren_comb', 'old_log', 'gold_whistle'];
