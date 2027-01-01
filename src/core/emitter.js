// Минимальная шина событий: симуляция сообщает, рендер/звук/интерфейс слушают.
export class Emitter {
  constructor() { this.map = new Map(); }
  on(type, fn) {
    if (!this.map.has(type)) this.map.set(type, []);
    this.map.get(type).push(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    const l = this.map.get(type);
    if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
  }
  // Ошибка одного слушателя (скажем, эффекта) не должна ломать шаг симуляции
  emit(type, ...args) {
    const l = this.map.get(type);
    if (l) for (let i = 0; i < l.length; i++) { try { l[i](...args); } catch (e) { console.error(`Слушатель «${type}»:`, e); } }
  }
}
