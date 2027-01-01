// Корабли. Единица длины — метр, скорость — м/с (на экране показывается в узлах, 1:1).
//   L, B, D  — длина, ширина, осадка;  H — высота борта над ватерлинией
//   vmax     — скорость на лучшем курсе при среднем ветре
//   turn     — угловая скорость на полном ходу, град/с
//   tau      — инерция разгона, с;  grip — сопротивление дрейфу, 1/с
//   guns     — орудий на борт;  maxCal — предельный калибр
export const SHIPS = {
  tartane: { id: 'tartane', name: 'Тартана', tier: 1, L: 15, B: 4.8, D: 1.3, H: 1.9, masts: 1, rig: 'fore', vmax: 13.5, turn: 36, tau: 2.8, grip: 1.9, hull: 260, sails: 120, crewMin: 5, crewMax: 26, cargo: 32, guns: 3, maxCal: 6, reload: 5.4, price: 2400,
    desc: 'Рыбацкая лодка, возомнившая себя кораблём. Вёрткая и дешёвая.' },
  sloop: { id: 'sloop', name: 'Шлюп', tier: 1, L: 19, B: 5.8, D: 1.6, H: 2.3, masts: 1, rig: 'fore', vmax: 14.8, turn: 33, tau: 3.2, grip: 1.8, hull: 440, sails: 170, crewMin: 9, crewMax: 45, cargo: 52, guns: 5, maxCal: 8, reload: 5.8, price: 7000,
    desc: 'Любимец контрабандистов: быстрый, послушный, держится круто к ветру.' },
  lugger: { id: 'lugger', name: 'Люггер', tier: 2, L: 22, B: 6, D: 1.7, H: 2.5, masts: 2, rig: 'fore', vmax: 16, turn: 31, tau: 3.4, grip: 1.8, hull: 540, sails: 200, crewMin: 12, crewMax: 64, cargo: 48, guns: 6, maxCal: 8, reload: 6, price: 11500,
    desc: 'Три паруса и дурной нрав. Догонит почти любого, поспорит не с каждым.' },
  brig: { id: 'brig', name: 'Бриг', tier: 3, L: 27, B: 7.6, D: 2.2, H: 3.1, masts: 2, rig: 'square', vmax: 14.6, turn: 26, tau: 4.2, grip: 1.5, hull: 950, sails: 290, crewMin: 20, crewMax: 105, cargo: 98, guns: 8, maxCal: 12, reload: 6.6, price: 24000,
    desc: 'Рабочая лошадь морей. Равно хорош для торговли и для драки.' },
  flute: { id: 'flute', name: 'Флейт', tier: 3, L: 31, B: 8.8, D: 2.6, H: 3.6, masts: 3, rig: 'square', vmax: 12.2, turn: 20, tau: 5.2, grip: 1.4, hull: 1050, sails: 310, crewMin: 14, crewMax: 72, cargo: 230, guns: 6, maxCal: 12, reload: 7.2, price: 22000,
    desc: 'Голландский толстяк: бездонный трюм и маленькая команда.' },
  xebec: { id: 'xebec', name: 'Шебека', tier: 3, L: 30, B: 7.4, D: 1.9, H: 2.7, masts: 3, rig: 'lateen', vmax: 17, turn: 28, tau: 3.6, grip: 1.7, hull: 1000, sails: 300, crewMin: 26, crewMax: 150, cargo: 84, guns: 10, maxCal: 12, reload: 6.4, price: 39000,
    desc: 'Средиземноморская хищница. Латинские паруса, стремительный корпус.' },
  corvette: { id: 'corvette', name: 'Корвет', tier: 4, L: 34, B: 8.8, D: 2.6, H: 3.5, masts: 3, rig: 'square', vmax: 15.8, turn: 24, tau: 4.6, grip: 1.5, hull: 1750, sails: 390, crewMin: 32, crewMax: 175, cargo: 120, guns: 12, maxCal: 18, reload: 7, price: 62000,
    desc: 'Военная элегантность: скорость малого корабля, зубы большого.' },
  galleon: { id: 'galleon', name: 'Галеон', tier: 4, L: 40, B: 11.2, D: 3.5, H: 5, masts: 3, rig: 'square', vmax: 11.6, turn: 15.5, tau: 6.8, grip: 1.25, hull: 2900, sails: 480, crewMin: 40, crewMax: 240, cargo: 330, guns: 14, maxCal: 24, reload: 8.6, price: 88000,
    desc: 'Плавучая крепость с золотом в трюме. Разворачивается полдня.' },
  frigate: { id: 'frigate', name: 'Фрегат', tier: 5, L: 43, B: 10.6, D: 3.2, H: 4.6, masts: 3, rig: 'square', vmax: 15, turn: 20.5, tau: 5.6, grip: 1.45, hull: 3200, sails: 540, crewMin: 55, crewMax: 285, cargo: 175, guns: 18, maxCal: 24, reload: 7.8, price: 135000,
    desc: 'Гроза торговых путей. Догонит слабого, уйдёт от сильного.' },
  indiaman: { id: 'indiaman', name: 'Ост-индский корабль', tier: 5, L: 45, B: 12.2, D: 3.7, H: 5.2, masts: 3, rig: 'square', vmax: 12.4, turn: 15, tau: 7, grip: 1.25, hull: 3400, sails: 560, crewMin: 45, crewMax: 225, cargo: 440, guns: 14, maxCal: 18, reload: 8.6, price: 125000,
    desc: 'Мечта негоцианта: везёт целое состояние и умеет его защитить.' },
  lineship: { id: 'lineship', name: 'Линейный корабль', tier: 6, L: 51, B: 13.4, D: 4.2, H: 6.6, masts: 3, rig: 'square', vmax: 12.8, turn: 14.5, tau: 7.8, grip: 1.25, hull: 5600, sails: 720, crewMin: 100, crewMax: 460, cargo: 230, guns: 26, maxCal: 32, reload: 9.2, price: 290000,
    desc: 'Две орудийные палубы и никаких сомнений.' },
  manowar: { id: 'manowar', name: 'Мановар', tier: 7, L: 57, B: 15, D: 4.8, H: 8.2, masts: 3, rig: 'square', vmax: 12, turn: 12.5, tau: 9, grip: 1.15, hull: 8600, sails: 900, crewMin: 140, crewMax: 660, cargo: 280, guns: 34, maxCal: 42, reload: 10.2, price: 540000,
    desc: 'Три палубы, сто пушек и собственное мнение по любому вопросу.' },
};
export const SHIP_LIST = Object.values(SHIPS);

// Полярная диаграмма: доля vmax в зависимости от угла между носом и направлением,
// ОТКУДА дует ветер (0° — против ветра, 180° — фордевинд). Шаг 30°.
// Против ветра скорость умышленно не нулевая: игроку не нужно лавировать часами.
const POLAR = {
  fore: [0.34, 0.56, 0.86, 1.0, 0.98, 0.88, 0.78],
  lateen: [0.32, 0.54, 0.84, 1.0, 0.99, 0.9, 0.8],
  square: [0.24, 0.38, 0.68, 0.92, 1.0, 0.97, 0.9],
};
export function polar(rig, angle) {
  const t = POLAR[rig] || POLAR.square;
  const a = (Math.abs(angle) * 180) / Math.PI / 30;
  const i = Math.min(5, Math.floor(a)), f = a - i;
  const s = f * f * (3 - 2 * f);
  return t[i] + (t[i + 1] - t[i]) * s;
}

// Калибры: урон ядра по корпусу
export const CALIBERS = {
  6: { dmg: 18, price: 60 }, 8: { dmg: 21, price: 95 }, 12: { dmg: 26, price: 170 },
  18: { dmg: 31, price: 300 }, 24: { dmg: 36, price: 480 }, 32: { dmg: 42, price: 760 }, 42: { dmg: 50, price: 1150 },
};
export const CALIBER_LIST = [6, 8, 12, 18, 24, 32, 42];
export const GUN_KINDS = {
  cannon: { id: 'cannon', name: 'Пушки', range: 135, speed: 78, dmg: 1, reload: 1, spread: 1, price: 1, desc: 'Золотая середина: дальность, урон и скорострельность в равновесии.' },
  culverin: { id: 'culverin', name: 'Кулеврины', range: 185, speed: 92, dmg: 0.82, reload: 1.14, spread: 0.72, price: 1.35, desc: 'Длинный ствол: бьют дальше и точнее, но урон ниже и перезарядка дольше.' },
  carronade: { id: 'carronade', name: 'Карронады', range: 92, speed: 62, dmg: 1.5, reload: 0.9, spread: 1.35, price: 1.25, desc: 'Короткие и злые. В упор сносят борта, издали бесполезны.' },
};

export const AMMO = {
  round: { id: 'round', name: 'Ядра', short: 'Корпус', hull: 1, sail: 0.22, crew: 0.012, range: 1, reload: 1, price: 0, desc: 'Ломают корпус. Запас не ограничен.' },
  chain: { id: 'chain', name: 'Книппели', short: 'Паруса', hull: 0.16, sail: 1.15, crew: 0.004, range: 0.85, reload: 1, price: 9, desc: 'Рвут паруса и такелаж. Цель теряет ход.' },
  grape: { id: 'grape', name: 'Картечь', short: 'Команда', hull: 0.1, sail: 0.12, crew: 0.085, range: 0.58, reload: 0.9, price: 8, desc: 'Косит команду вблизи. Готовит абордаж.' },
  fire: { id: 'fire', name: 'Брандскугели', short: 'Пожар', hull: 0.7, sail: 0.5, crew: 0.012, range: 0.9, reload: 1.2, price: 22, desc: 'Раскалённые ядра. Поджигают цель.' },
};
export const AMMO_LIST = ['round', 'chain', 'grape', 'fire'];
