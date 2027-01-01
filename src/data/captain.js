export const OFFICERS = {
  navigator: { id: 'navigator', name: 'Штурман', icon: 'compass', fx: { vmax: 0.03, upwind: 0.08 }, text: (l) => `+${3 * l}% скорости, +${8 * l}% хода против ветра` },
  gunner: { id: 'gunner', name: 'Канонир', icon: 'cannon', fx: { reload: -0.06, spread: -0.08 }, text: (l) => `−${6 * l}% перезарядки, −${8 * l}% разброса` },
  bosun: { id: 'bosun', name: 'Боцман', icon: 'sabre', fx: { board: 0.12, rig: 0.15 }, text: (l) => `+${12 * l}% силы абордажа, проворнее работа с парусами` },
  carpenter: { id: 'carpenter', name: 'Плотник', icon: 'hammer', fx: { repair: 0.15, regen: 1 }, text: (l) => `Чинит корабль на ходу (×${l}), +${15 * l}% к ремонту` },
  purser: { id: 'purser', name: 'Казначей', icon: 'coin', fx: { trade: 0.015 }, text: (l) => `Наценка рынков ниже на ${(1.5 * l).toLocaleString('ru')}%` },
  surgeon: { id: 'surgeon', name: 'Врач', icon: 'heart', fx: { crewSave: 0.14 }, text: (l) => `−${14 * l}% потерь команды` },
};
export const OFFICER_LIST = Object.keys(OFFICERS);
export const OFFICER_COST = [0, 900, 3600, 11000];
export const OFFICER_NAMES = ['Марта Клювовски', 'Старый Йост', 'Бенедикт Грош', 'Тихая Сью', 'Амадеу Рейс', 'Ингрид Соль', 'Пако Три Пальца', 'Мбеки', 'Отец Клод', 'Дора Флинт', 'Гвидо Ламберти', 'Эрна Штиль', 'Каэтано', 'Юнга Пирс', 'Лазарь Пробка', 'Мойра Финн', 'Хасан аль-Бахри', 'Вероника Дрейк'];

// Таланты капитана: три ветки по пять ступеней. Ступень открывается, если взяты все предыдущие в ветке.
export const PERKS = {
  sea: {
    name: 'Мореход', icon: 'helm', list: [
      { id: 'sea1', name: 'Чувство ветра', text: '+5% скорости', fx: { vmax: 0.05 } },
      { id: 'sea2', name: 'Твёрдая рука', text: '+12% поворотливости', fx: { turn: 0.12 } },
      { id: 'sea3', name: 'Лоция', text: 'Порты видны издалека, мели наносят вдвое меньше урона', fx: { ground: -0.5, sight: 1 } },
      { id: 'sea4', name: 'Круто к ветру', text: '+25% хода против ветра', fx: { upwind: 0.25 } },
      { id: 'sea5', name: 'Адмиральский вымпел', text: 'Четвёртый корабль в эскадре', fx: { squad: 1 } },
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
};
export const PERK_BY_ID = {};
for (const b of Object.values(PERKS)) for (const p of b.list) PERK_BY_ID[p.id] = p;
export const MAX_LEVEL = 20;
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
};
export const RELIC_TREASURE = ['st_elmo', 'iron_nail', 'merchant_scale', 'siren_comb'];
