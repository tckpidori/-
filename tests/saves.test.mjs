// Сохранения: браузер плюс необязательное облако. Облако здесь поддельное, но ведёт себя как настоящее:
// сначала показывает нашу запись неподтверждённой, отказывает без сети, молчит, пока нет связи.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Saves, saveInfo } from '../src/ui/saves.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Ждём события, а не отмеренное время: под нагрузкой таймеры опаздывают
const until = async (f, what = 'условие') => { for (let i = 0; i < 400; i++) { if (f()) return; await sleep(5); } assert.fail(`не дождались: ${what}`); };
const save = (day, name = 'Капитан Соль', extra = '') => JSON.stringify({ v: 2, profile: { name, level: 3 }, squad: [{ cls: 'sloop' }], day, extra });

function storage(init = {}, ok = true) {
  const m = new Map(Object.entries(init));
  return { m, ok, get: (k, d = null) => (m.has(k) ? m.get(k) : d), set(k, v) { if (!this.ok) return false; m.set(k, v); return true; }, del: (k) => m.delete(k) };
}
// Одно хранилище на всех «устройствах» игрока
function cloud() {
  const c = { doc: null, online: true, subs: new Set(), writes: 0, refuse: null };
  const snap = (d, meta) => ({ exists: !!d, data: () => d, metadata: { fromCache: false, hasPendingWrites: false, ...meta } });
  const tell = (meta, d = c.doc) => { for (const f of [...c.subs]) f(snap(d, meta)); };
  c.put = (d) => { c.doc = d; tell(); };               // запись с другого устройства
  c.back = () => { c.online = true; tell(); };          // связь вернулась
  c.claude = (id = 'u_1') => ({ use: async (n) => (n === 'user' ? { id: async () => id } : n === 'db' ? {
    doc: (path) => { c.path = path; return {
      onSnapshot(f) { c.subs.add(f); if (c.online) queueMicrotask(() => c.subs.has(f) && f(snap(c.doc))); return () => c.subs.delete(f); },
      async set(d) {
        tell({ hasPendingWrites: true, fromCache: !c.online }, d);
        await sleep(2);
        if (!c.online) { tell({ fromCache: true }); throw { code: 'unavailable' }; }
        if (c.refuse) { tell(); throw { code: c.refuse }; }
        c.doc = { ...d }; c.writes++; tell();
      },
    }; },
  } : null) });
  return c;
}
const make = (st, opts = {}) => new Saves({ key: 'k', storage: st, gap: 8, slow: 40, ...opts });

test('сохранение без облака: пишется в браузер и читается обратно', () => {
  const st = storage(), s = make(st);
  assert.equal(s.json, null); assert.equal(s.status, 'local');
  assert.equal(s.write(save(3)), true);
  assert.equal(s.write(save(3)), false, 'та же строка не считается новой');
  const again = make(st);
  assert.equal(again.json, save(3)); assert.deepEqual(again.info, { day: 3, name: 'Капитан Соль', level: 3 });
  assert.equal(saveInfo('{"что-то":1}'), null); assert.equal(saveInfo('не json'), null);
  assert.equal(make(storage({ k: 'мусор' })).json, null, 'мусор в хранилище не считается сохранением');
});

test('браузер не даёт сохранять: об этом известно, а облако выручает', async () => {
  const st = storage({}, false), c = cloud(), s = make(st);
  assert.equal(s.status, 'none');
  await s.connect(c.claude()); await until(() => s.status === 'cloud', 'облако ответило');
  s.play(); s.write(save(5), true); await until(() => c.doc && c.doc.json === save(5), 'запись дошла');
  // Новая вкладка того же игрока ничего не помнит, но находит игру в облаке
  const s2 = make(storage({}, false)); let changed = 0; s2.onChange = () => changed++;
  await s2.connect(c.claude()); await until(() => s2.json === save(5), 'игра нашлась');
  assert.equal(changed, 1);
});

test('пока облако не ответило, туда ничего не пишется', async () => {
  const c = cloud(); c.online = false; c.doc = { v: 1, t: 50, dev: 'другое', json: save(40) };
  const s = make(storage()); let asked = null; s.onRemote = (r) => { asked = r; };
  await s.connect(c.claude());
  assert.equal(s.status, 'wait');
  s.play(); s.write(save(1), true); s.flush();
  await until(() => s.status === 'local', 'долгое молчание: считаем, что сохраняемся только здесь');
  assert.equal(c.writes, 0, 'без ответа облака запись не уходит'); assert.equal(c.doc.json, save(40));
  c.back(); await until(() => asked, 'нашлась чужая игра');
  s.flush(); await sleep(20);
  assert.equal(c.writes, 0, 'чужую игру не затираем, а спрашиваем');
  assert.equal(asked.day, 40); assert.equal(s.status, 'cloud');
});

test('пустое облако получает здешнюю игру; записи идут по одной и не чаще паузы', async () => {
  const c = cloud(), st = storage({ k: save(7) }), s = make(st, { gap: 400 });
  await s.connect(c.claude()); await until(() => s.status === 'cloud', 'облако ответило');
  s.flush(); await sleep(10);
  assert.equal(c.writes, 0, 'на титуле ничего не отправляем');
  s.play(); await until(() => c.writes === 1, 'первая запись');
  assert.equal(c.doc.json, save(7)); assert.equal(c.path, 'data/users/u_1/save');
  for (let d = 8; d < 14; d++) { s.write(save(d), true); await sleep(3); }
  assert.equal(c.writes, 1, 'частые сохранения ждут паузу');
  await until(() => c.writes === 2, 'запись после паузы');
  assert.equal(c.doc.json, save(13), 'и уходят одной записью');
  s.write(save(13), true); s.flush(); await sleep(20); assert.equal(c.writes, 2, 'без перемен ничего не пишется');
  assert.equal(c.doc.day, 13); assert.equal(c.doc.name, 'Капитан Соль');
});

test('второе устройство на титуле молча получает игру, ушедшую дальше', async () => {
  const c = cloud(), a = make(storage({ k: save(10) })), stB = storage({ k: save(10) }), b = make(stB);
  await a.connect(c.claude()); a.play(); await until(() => c.writes === 1, 'первая запись');
  await b.connect(c.claude()); await until(() => b.status === 'cloud', 'облако ответило второму');
  assert.equal(b.json, save(10)); assert.equal(b.remote, null);
  let changed = 0; b.onChange = () => changed++; b.onRemote = () => assert.fail('спрашивать не о чем');
  a.write(save(11), true); await until(() => b.json === save(11), 'второе устройство получило игру');
  assert.equal(changed, 1); assert.equal(stB.m.get('k'), save(11));
  // После перезагрузки то же устройство не считает эту запись новой
  const b2 = make(stB); b2.onChange = () => assert.fail('уже взято'); b2.onRemote = () => assert.fail('уже взято');
  await b2.connect(c.claude()); await until(() => b2.status === 'cloud', 'облако ответило после перезагрузки');
  assert.equal(b2.json, save(11));
});

test('молча не берём ни меньший срок, ни чужого капитана, ни поверх несохранённого', async () => {
  for (const [local, remote, why] of [[save(30), save(2), 'день меньше'], [save(30), save(31, 'Капитан Крюк'), 'другой капитан']]) {
    const c = cloud(), a = make(storage({ k: local })); await a.connect(c.claude()); a.play(); await until(() => c.writes === 1, 'первая запись');
    const st = storage({ k: local, 'k-meta': JSON.stringify({ t: a.t, ack: a.t, synced: a.t }) }), b = make(st); let asked = null; b.onRemote = (r) => { asked = r; };
    c.put({ v: 1, t: a.t + 5, dev: 'третье', json: remote });
    await b.connect(c.claude()); await until(() => asked, why);
    assert.equal(b.json, local, why);
  }
  // Здесь есть перемены, которых облако не видело
  const c = cloud(); c.doc = { v: 1, t: 900, dev: 'другое', json: save(50) };
  const b = make(storage({ k: save(45), 'k-meta': JSON.stringify({ t: 800, ack: 700, synced: 700 }) })); let asked = null; b.onRemote = (r) => { asked = r; };
  await b.connect(c.claude()); await until(() => asked, 'спросили про облачную игру');
  assert.equal(asked.day, 50); assert.equal(b.json, save(45));
});

test('идёт игра: чужую запись не берём молча, а спрашиваем; «взять» и «оставить» работают', async () => {
  const c = cloud(), a = make(storage({ k: save(10) })), b = make(storage({ k: save(10) }));
  await a.connect(c.claude()); await b.connect(c.claude()); await until(() => a.status === 'cloud' && b.status === 'cloud', 'облако ответило обоим');
  const asked = []; b.onRemote = (r) => asked.push(r);
  a.play(); await until(() => c.writes === 1, 'первая запись');
  b.play(); b.flush(); await sleep(20); assert.equal(c.writes, 1, 'у второго та же игра: писать нечего');
  a.write(save(12), true); await until(() => asked.length, 'второе устройство спросило игрока');
  assert.equal(asked[0].day, 12); assert.equal(b.json, save(10));
  b.write(save(11), true); b.flush(); await sleep(20);
  assert.equal(c.doc.json, save(12), 'пока игрок не ответил, облако не трогаем');
  a.write(save(13), true); await until(() => b.remote.day === 13, 'вопрос обновился');
  assert.equal(asked.length, 1, 'второй раз о том же не спрашиваем');
  // Оставить здешнее: оно заменит облачное, а первое устройство узнает об этом
  const askedA = []; a.onRemote = (r) => askedA.push(r);
  b.keep(); await until(() => c.doc.json === save(11), 'здешняя игра заменила облачную');
  assert.equal(b.remote, null);
  await until(() => askedA.length, 'первое устройство спросило игрока'); assert.equal(askedA[0].day, 11);
  // Взять облачное
  const w = c.writes;
  assert.equal(a.take(), save(11)); assert.equal(a.json, save(11)); assert.equal(a.remote, null);
  a.flush(); await sleep(20); assert.equal(c.writes, w, 'взятое уже лежит в облаке'); assert.equal(a.take(), null);
});

test('без сети записи не теряются: уходят, когда связь вернётся', async () => {
  const c = cloud(), s = make(storage({ k: save(1) }));
  await s.connect(c.claude()); s.play(); await until(() => c.writes === 1, 'первая запись');
  c.online = false; s.write(save(2), true);
  await until(() => s.status === 'local', 'после пары неудач честно говорим, что облако не отвечает');
  assert.equal(c.doc.json, save(1));
  c.back(); await until(() => c.doc.json === save(2), 'запись ушла, когда связь вернулась');
  await until(() => s.status === 'cloud', 'облако снова с нами');
});

test('облако отказало насовсем: больше не стучимся, игра сохраняется в браузере', async () => {
  for (const code of ['quota_exceeded', 'not_granted']) {
    const c = cloud(), st = storage({ k: save(1) }), s = make(st);
    await s.connect(c.claude()); s.play(); await until(() => c.writes === 1, 'первая запись');
    c.refuse = code; let tried = 0;
    s.write(save(2), true); await until(() => s.status === 'local', `отказ ${code} замечен`);
    for (let d = 3; d < 6; d++) { s.write(save(d), true); s.flush(); await sleep(10); tried++; }
    assert.equal(c.writes, 1); assert.equal(s.status, 'local'); assert.equal(st.m.get('k'), save(5)); assert.equal(tried, 3);
  }
  // Слишком большое сохранение в облако даже не отправляем
  const c = cloud(), s = make(storage());
  await s.connect(c.claude()); await until(() => s.status === 'cloud', 'облако ответило');
  s.play(); s.write(save(1, 'Капитан Соль', 'я'.repeat(130000)), true); await until(() => s.status === 'local', 'слишком большое замечено');
  assert.equal(c.writes, 0);
});

test('нет просмотрщика, нет входа, нет хранилища — остаёмся на браузере без ошибок', async () => {
  const s = make(storage());
  await s.connect(undefined); assert.equal(s.status, 'local');
  await s.connect({ use: async () => null }); assert.equal(s.status, 'local');
  const s2 = make(storage()); await s2.connect({ use: async (n) => (n === 'user' ? { id: async () => null } : {}) }); assert.equal(s2.status, 'local');
  const s3 = make(storage()); await s3.connect({ use: async () => { throw new Error('сломано'); } }); assert.equal(s3.status, 'local');
  // Гость, которому нельзя писать: облако даже не слушаем
  const c = cloud(), guest = c.claude(), s4 = make(storage());
  await s4.connect({ use: async (n) => (n === 'user' ? { id: async () => 'u_2', can: async () => false } : guest.use(n)) });
  assert.equal(s4.status, 'local'); assert.equal(c.subs.size, 0);
  s3.play(); assert.equal(s3.write(save(2)), true); s3.flush();
});

test('снимок при обновлении страницы берётся, только если он новее; уход со страницы отправляет сразу', async () => {
  const st = storage({ k: save(5), 'k-meta': JSON.stringify({ t: 1000, ack: 0, synced: 0 }) }), s = make(st);
  assert.equal(s.offer(save(4), 900), false); assert.equal(s.offer('мусор', 5000), false); assert.equal(s.offer(save(5), 5000), false);
  assert.equal(s.offer(save(6), 2000), true); assert.equal(st.m.get('k'), save(6));
  const c = cloud(), f = make(storage({ k: save(1) }), { gap: 5000 });
  await f.connect(c.claude()); f.play(); await until(() => c.writes === 1, 'первая запись');
  f.write(save(2)); await sleep(15); assert.equal(c.writes, 1, 'обычная запись ждёт долгую паузу');
  f.flush(); await until(() => c.doc.json === save(2), 'уход со страницы отправил сразу');
});
