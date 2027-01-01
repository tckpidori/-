// Модули корабля. Цена уровня = цена корабля × cost[уровень]; материалы масштабируются размером.
//  fx — прирост за уровень: множители складываются, затем применяются к базовым характеристикам.
export const MODULES = {
  hull: { id: 'hull', name: 'Обшивка корпуса', icon: 'shield', max: 5, cost: [0.07, 0.1, 0.14, 0.19, 0.25], mats: { timber: 8, iron: 3 }, fx: { hull: 0.11 }, text: '+11% прочности корпуса' },
  sails: { id: 'sails', name: 'Парусное вооружение', icon: 'sail', max: 4, cost: [0.07, 0.11, 0.16, 0.22], mats: { cloth: 4, timber: 3 }, fx: { vmax: 0.045, sails: 0.14 }, text: '+4,5% скорости, +14% прочности парусов' },
  rudder: { id: 'rudder', name: 'Руль и такелаж', icon: 'helm', max: 3, cost: [0.05, 0.09, 0.14], mats: { timber: 4, tools: 2 }, fx: { turn: 0.1, rig: 0.2 }, text: '+10% поворотливости, быстрее работа с парусами' },
  copper: { id: 'copper', name: 'Медная обшивка днища', icon: 'fin', max: 3, cost: [0.08, 0.12, 0.17], mats: { iron: 5, tools: 2 }, fx: { vmax: 0.03, ground: -0.25 }, text: '+3% скорости, −25% урона от мелей' },
  hold: { id: 'hold', name: 'Расширение трюма', icon: 'crate', max: 3, cost: [0.05, 0.08, 0.12], mats: { timber: 9 }, fx: { cargo: 0.16 }, text: '+16% вместимости' },
  quarters: { id: 'quarters', name: 'Кубрики', icon: 'crew', max: 3, cost: [0.05, 0.08, 0.12], mats: { timber: 5, cloth: 2 }, fx: { crew: 0.13 }, text: '+13% мест для команды' },
  carriage: { id: 'carriage', name: 'Орудийные станки', icon: 'cannon', max: 4, cost: [0.06, 0.1, 0.15, 0.21], mats: { iron: 4, tools: 3 }, fx: { reload: -0.07 }, text: '−7% времени перезарядки' },
  optics: { id: 'optics', name: 'Прицелы и угломеры', icon: 'scope', max: 3, cost: [0.05, 0.09, 0.14], mats: { tools: 4 }, fx: { spread: -0.14, range: 0.04 }, text: '−14% разброса, +4% дальности' },
  ram: { id: 'ram', name: 'Таран', icon: 'ram', max: 2, cost: [0.06, 0.12], mats: { iron: 8 }, fx: { ram: 0.9 }, text: '+90% урона тараном, вдвое меньше урона себе' },
  chasers: { id: 'chasers', name: 'Погонные орудия', icon: 'bow', max: 2, cost: [0.08, 0.13], mats: { iron: 5, powder: 3 }, fx: {}, text: 'Носовые пушки сами бьют по цели впереди' },
  pumps: { id: 'pumps', name: 'Помпы и запас досок', icon: 'pump', max: 3, cost: [0.04, 0.07, 0.11], mats: { timber: 4, tools: 2 }, fx: { repair: 0.25, fireproof: 0.25 }, text: '+25% к ремонту и тушению пожаров' },
};
export const MODULE_LIST = Object.keys(MODULES);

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
