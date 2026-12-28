import { CARDS } from '../data/cards';
import { RULES } from '../data/rules';
import { TERRAIN } from '../data/terrain';
import {
  airBattle,
  type Clash,
  attackAngle,
  enemyOf,
  FIRE_RAID_DAMAGE,
  fireDamage,
  volleyBonus,
  groundAt,
  hasNightAttack,
  INFRASTRUCTURE,
  isAircraft,
  patrolName,
  tacticArea,
  tileOf,
  unitAttackValue,
  unitDef,
  type Action,
  type GameState,
  type Unit,
} from '../engine/game';
import { coordToKey, distance, keyToCoord, MAP_SIZE } from '../engine/map';
import { suppliedTiles } from '../engine/supply';
import type { Side } from '../engine/types';
import { getPlayerView, sightOf, type PlayerView, type ViewUnit } from '../engine/vision';
import { art } from './art';
import { FORT_NAMES } from './GamePanel';

/*
  Ход как фильм: действия хода складываются в запись, а запись режется на эпизоды.
  Удар — отдельный эпизод, перемещения подряд — один общий, в конце — итоги.
  Всё считается глазами зрителя: что было в тумане, остаётся в тумане.
*/

export interface Step {
  action: Action;
  prev: GameState;
  next: GameState;
}

export interface Shooter {
  id: string;
  title: string;
  art: string | null;
  side: Side;
  /** Откуда бьёт; null — из тумана. */
  from: string | null;
  /** Крупно справа: вклад в удар. */
  value: string;
  /** Чем он участвует: подпись под числом. */
  label?: string;
  /** Мелко под названием: откуда и с какой стороны. */
  note: string;
  /** Что сказать, когда выбран только он. */
  detail: string;
  /** Сколько прочности потерял сам. */
  lost: number;
  dead: boolean;
  /** Самолёт не дошёл до цели: его перехватили или связали воздушным боем. */
  stopped?: boolean;
}

export interface Loss {
  id: string;
  side: Side;
  title: string;
  art: string;
  at: string;
  before: number;
  after: number;
}

interface Base {
  side: Side;
  /** Первый шаг записи, который вошёл в эпизод. */
  step: number;
  before: GameState;
  after: GameState;
  /** Клетки, которые камера держит в кадре; пусто — вся карта. */
  cells: string[];
  /** Все видимые потери эпизода. */
  losses: Loss[];
}

export interface StrikeScene extends Base {
  type: 'strike';
  kind: 'attack' | 'fire' | 'air' | 'raid';
  action: Action;
  at: string;
  shooters: Shooter[];
  /** Условная клетка, с которой прилетает огонь из тумана: только сторона, а не настоящее место. */
  fog: string | null;
  /** Почему чужой огонь прилетел оттуда, куда игрок не видит. */
  fogNote: string;
  /** Потери на клетке-цели. */
  hits: Loss[];
  /** Крупная плашка на клетке: «−3» или чем кончилось. */
  tag: string;
  caption: string;
  tone: 'good' | 'bad';
  /** Зенитки, которые били по самолётам. */
  flak: string[];
  /** Карта-ответ защитника. */
  reply: string | null;
  /** Бой ещё не решён: игрок выбирает ответ. */
  awaiting: boolean;
}

export interface CardScene extends Base {
  type: 'card';
  action: Action;
  cardId: string;
}

export interface MarchItem {
  id: string;
  side: Side;
  title: string;
  art: string | null;
  /** Клетки пути; null — часть пути в тумане. */
  from: string | null;
  to: string | null;
  text: string;
  /** Подпись на клетке. */
  tag?: string;
}

export interface MarchScene extends Base {
  type: 'march';
  items: MarchItem[];
}

export interface SummaryScene extends Base {
  type: 'summary';
  /** Клетка с потерями → эпизод, где это случилось. */
  marks: { at: string; side: Side; text: string; scene: number }[];
}

/** Два патруля сошлись: самолёт одного оказался в зоне другого. */
export interface DuelScene extends Base {
  type: 'duel';
  /** Над какой клеткой дрались. */
  at: string;
  /** Истребитель стороны, чей ход, и его противник. */
  own: Loss;
  foe: Loss;
  clash: Clash;
  /** Кто после боя ушёл на аэродром. */
  landed: string[];
}

export type Scene = StrikeScene | CardScene | MarchScene | DuelScene | SummaryScene;

const ANGLES = { front: 'в лоб', flank: 'с фланга', rear: 'с тыла' } as const;

const unitArt = (s: GameState, u: Pick<Unit, 'side' | 'role'>) => art(`cards/${s.sides[u.side].nation}_${u.role}.webp`);
const sum = (list: Loss[]) => list.reduce((n, l) => n + l.before - l.after, 0);

interface Frame extends Step {
  index: number;
  was: PlayerView;
  now: PlayerView;
}

/** Видимые потери шага: свои — все, чужие — только на клетках, которые зритель видит. */
function lossesOf(f: Frame, viewer: Side): Loss[] {
  const out: Loss[] = [];
  const after = new Map(f.next.units.map((u) => [u.id, u]));
  // Потери в бою патрулей — в своём эпизоде.
  const duelists = new Set(f.next.dogfights?.flatMap((d) => [d.own, d.foe]));
  for (const u of f.prev.units) {
    if (duelists.has(u.id)) continue;
    const hp = Math.max(0, after.get(u.id)?.hp ?? 0);
    if (hp >= u.hp) continue;
    if (u.side !== viewer && !f.was.visible.has(u.at) && !f.now.visible.has(u.at)) continue;
    out.push({ id: u.id, side: u.side, title: unitDef(f.prev, u).title, art: unitArt(f.prev, u), at: u.at, before: u.hp, after: hp });
  }
  return out;
}

const texts = (f: Frame, viewer: Side) =>
  f.next.log
    .slice(f.prev.log.length)
    .filter((e) => !e.only || e.only === viewer)
    .map((e) => e.text);

/**
  Батареи, которые помогли атаке. Их сумма ограничена правилами, поэтому у каждой числа нет, если их несколько.
  Чужие из тумана — одной строкой: ни места, ни сколько их, игрок не знает.
*/
function supportOf(f: Frame, side: Side, seen: (key: string) => boolean, total: string): Shooter[] {
  const old = new Map(f.prev.units.map((u) => [u.id, u.supportedTurn]));
  const used = f.next.units.filter((u) => u.side === side && old.has(u.id) && old.get(u.id) !== u.supportedTurn);
  const known = used.filter((u) => seen(u.at) && f.now.units.some((x) => x.id === u.id && x.role));
  const base = { side, label: 'поддержка', lost: 0, dead: false, detail: 'Артиллерия прибавляет к силе атаки, сама прочность не снимает.' };
  const out: Shooter[] = known.map((u) => ({
    ...base,
    id: u.id,
    title: unitDef(f.next, u).title,
    art: unitArt(f.next, u),
    from: u.at,
    value: '',
    note: `с ${u.at}`,
  }));
  if (used.length > known.length) out.push({ ...base, id: 'support', title: 'Артиллерия', art: null, from: null, value: '', note: 'из тумана' });
  if (out.length === 1 && total) out[0].value = `+${total}`;
  return out;
}

/**
  Откуда противник знал, куда стрелять. Наводчик называется, только если игрок сам его видит;
  иначе — общие слова, по которым скрытую роту не вычислить.
*/
function fogNoteOf(f: Frame, side: Side, at: string, kind: StrikeScene['kind']): string {
  if (kind === 'attack') return 'Цель видят сами атакующие. Батарея стоит дальше, чем вы видите.';
  const spotter = f.was.units.find((v) => {
    const u = v.side === side && v.role && f.prev.units.find((x) => x.id === v.id);
    return u && !isAircraft(f.prev, u) && distance(keyToCoord(u.at), keyToCoord(at)) <= sightOf(f.prev, u);
  });
  const far = kind === 'raid' ? 'Дальняя артиллерия стоит за картой.' : 'Батарея стоит дальше, чем вы видите.';
  if (spotter) return `Навела ${unitDef(f.prev, { side, role: spotter.role! }).title} с ${spotter.at}. ${far}`;
  if (kind === 'fire' && INFRASTRUCTURE.includes(tileOf(f.prev, at).terrain))
    return `Мосты, аэродромы, станции и КП есть на картах обеих сторон: по ним бьют без разведки. ${far}`;
  return `Противник разведал ${at}, но кем — вам не видно. ${far}`;
}

function strikeOf(f: Frame, viewer: Side): StrikeScene | null {
  const { prev, next } = f;
  const reacting = f.action.type === 'react';
  const a = reacting ? prev.pending!.action : f.action;
  const raid = a.type === 'play';
  if (a.type !== 'attack' && a.type !== 'fire' && a.type !== 'sortie' && !raid) return null;
  const at = a.target!;
  const side = prev.active;
  const enemy = enemyOf(side);
  const own = side === viewer;
  const awaiting = f.action.type === 'attack' && !!next.pending;
  const seen = (key: string) => own || f.was.visible.has(key) || f.now.visible.has(key);
  const target = tileOf(prev, at);
  const losses = lossesOf(f, viewer);
  const lossBy = new Map(losses.map((l) => [l.id, l]));
  const log = texts(f, viewer);
  const kind = a.type === 'sortie' ? 'air' : raid ? 'raid' : a.type;

  let shooters: Shooter[];
  if (raid) {
    const card = CARDS.fireRaid;
    shooters = [
      {
        id: 'raid',
        title: card.name,
        art: art('cards/tac_fireRaid.webp'),
        side,
        from: null,
        value: `−${FIRE_RAID_DAMAGE}`,
        note: 'дальняя артиллерия',
        detail: card.text,
        lost: 0,
        dead: false,
      },
    ];
  } else {
    const supply = suppliedTiles(prev.map, side);
    const battle =
      a.type === 'sortie'
        ? airBattle(
            prev,
            prev.units.filter((u) => a.unitIds.includes(u.id)),
            at,
          )
        : null;
    const stopped = new Set([...(battle?.duels ?? []).map((x) => x.escort.id), ...(battle?.turned ?? []).map((x) => x.plane.id)]);
    shooters = a.unitIds.flatMap((id): Shooter[] => {
      const u = prev.units.find((x) => x.id === id);
      if (!u) return [];
      // До ответа на атаку скрытая рота остаётся скрытой.
      if (awaiting && !own && !f.now.units.find((x) => x.id === id)?.role)
        return [
          { id, title: 'Скрытая рота', art: null, side, from: seen(u.at) ? u.at : null, value: '?', note: `с ${u.at}`, detail: '', lost: 0, dead: false },
        ];
      const def = unitDef(prev, u);
      const from = seen(u.at) ? u.at : null;
      const loss = lossBy.get(id);
      const after = next.units.find((x) => x.id === id)?.hp ?? 0;
      const lost = a.type === 'sortie' ? u.hp - after : loss ? loss.before - loss.after : 0;
      // Чужой самолёт сбивают над целью, а числится он на своём аэродроме в тумане: среди видимых потерь его нет.
      const dead = a.type === 'sortie' ? after <= 0 : loss?.after === 0;
      let value = '';
      let label: string | undefined;
      let note = from ? `с ${from}` : 'из тумана';
      let detail = '';
      if (a.type === 'attack') {
        const v = unitAttackValue(prev, u, target, supply.has(u.at), hasNightAttack(prev, side));
        const angle = attackAngle(enemy, u.at, at);
        value = `${v}`;
        label = 'атака';
        note += ` · ${ANGLES[angle]}`;
        detail = `${def.title}: атака ${v}, удар ${ANGLES[angle]}${lost ? `. Потеряла прочности: ${lost}` : ''}.`;
      } else if (a.type === 'fire') {
        // Прибавка командующего — на весь залп: её показывает первая батарея.
        const extra = id === a.unitIds[0] ? volleyBonus(prev, u.side) : 0;
        const v = fireDamage(prev, u, target) + extra;
        value = `−${v}`;
        detail = `${def.title}: урон ${v} с учётом укрытия${extra ? `, из них +${extra} за первый залп` : ''}.`;
      } else {
        value = dead ? 'сбит' : lost ? `−${lost}` : 'цел';
        if (stopped.has(id)) label = 'перехвачен';
        const end = dead ? 'сбит' : lost ? `потерял прочности: ${lost}` : 'вернулся без потерь';
        detail = `${def.title}: ${stopped.has(id) ? `до цели не дошёл, ${end}` : end}.`;
      }
      return [
        {
          id,
          title: def.title,
          art: unitArt(prev, u),
          side,
          from,
          value,
          label,
          note,
          detail,
          lost: a.type === 'attack' ? lost : 0,
          dead,
          ...(stopped.has(id) ? { stopped: true } : {}),
        },
      ];
    });
  }
  if (shooters.length === 0) return null;
  if (a.type === 'attack' && !awaiting) shooters.push(...supportOf(f, side, seen, log.join(' ').match(/атакуют.*?поддержка (\d+).*? против/)?.[1] ?? ''));

  // Реактивная батарея и осколки задевают соседей — это в losses, но не в hits.
  const hits = losses.filter((l) => l.at === at && l.side === enemy);
  const n = sum(hits);
  const replyUid = f.action.type === 'react' ? f.action.uid : null;
  const reply = replyUid ? (prev.cards[enemy].hand.find((c) => c.uid === replyUid)?.cardId ?? null) : null;

  let tag = n ? `−${n}` : 'Без потерь';
  let caption = '';
  let good = own;
  if (awaiting) {
    tag = 'Атака';
    caption = `Противник атакует ${at}. У вас есть карта для ответа.`;
  } else if (a.type === 'attack') {
    const m = log.map((t) => t.match(/атакуют \w+: атака (\d+)(?: \(([^)]*)\))? против (\d+).*— (.+)\.$/)).find(Boolean);
    const taken = tileOf(next, at).owner === side;
    const won = m ? /сломлена|разгром/i.test(m[4]) : taken;
    if (m) {
      caption = `${m[4][0].toUpperCase()}${m[4].slice(1)}: атака ${m[1]} против ${m[3]}${m[2] ? ` · ${m[2]}` : ''}.`;
      if (!n) tag = won ? 'Взята' : 'Отбита';
    } else if (log.some((t) => /отходит на запасные/.test(t))) {
      caption = 'Защитники отошли до боя без потерь и оставили мины.';
      tag = 'Отход';
    } else if (log.some((t) => /сорвана контратакой/.test(t))) {
      caption = 'Контратака выбила всех атакующих ещё до боя.';
      tag = 'Сорвана';
    }
    if (taken) caption += ` ${target.keyPoint ? 'Опорный пункт' : 'Клетка'} ${at} ${own ? 'взят' : 'потерян'}${target.keyPoint ? '' : 'а'}.`;
    good = own === won;
  } else {
    const facing = groundAt(prev, at).filter((u) => u.side === enemy);
    const known = facing.length > 0 && (enemy === viewer || f.now.visible.has(at) || f.was.visible.has(at));
    const extra = losses.filter((l) => l.side === enemy && l.at !== at && !isAircraft(prev, prev.units.find((u) => u.id === l.id)!));
    const air = log.filter((t) => /Воздушный бой|перехватывает|Зенитки бьют/.test(t));
    const downed = kind === 'air' && shooters.every((x) => x.dead || x.stopped);
    const broken = log.filter((t) => /разрушено|разрушен\.|превращён|взорван/.test(t));
    caption = [
      ...air,
      ...broken,
      downed ? 'До цели никто не дошёл.' : '',
      !known && !broken.length && !downed ? 'Что с противником на клетке, не видно.' : '',
      n && !f.now.units.some((u) => u.at === at && u.side === enemy && !(u.role && isAircraft(next, { side: enemy, role: u.role })))
        ? `На ${at} никого не осталось: ${own ? 'клетку можно занять без боя' : 'клетка без защиты'}.`
        : '',
      extra.length ? `Задело соседей: −${sum(extra)}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (!caption)
      caption = hits.some((l) => l.after === 0)
        ? `Погибло рот: ${hits.filter((l) => l.after === 0).length}.`
        : 'За каждую снятую прочность оборона роты ниже на 1.';
    if (!n && !known) tag = broken.length ? 'Разрушено' : '?';
    if (downed) {
      tag = shooters.every((x) => x.dead) ? 'Сбиты' : 'Перехват';
      good = !own;
    }
  }

  const { col, row } = keyToCoord(at);
  const back = Math.min(MAP_SIZE - 1, Math.max(0, row + (side === 'attacker' ? -2 : 2)));
  const fog = shooters.some((x) => !x.from) ? coordToKey({ col: col + (col < MAP_SIZE / 2 ? 1 : -1), row: back }) : null;

  const flak =
    kind === 'air' && log.some((t) => /Зенитки бьют/.test(t))
      ? [
          ...new Set(
            prev.units
              .filter(
                (u) =>
                  u.side === enemy &&
                  distance(keyToCoord(u.at), keyToCoord(at)) <= RULES.flakRadius &&
                  unitDef(prev, u).traits?.includes('antiair') &&
                  (enemy === viewer || f.was.visible.has(u.at)),
              )
              .map((u) => u.at),
          ),
        ]
      : [];
  return {
    type: 'strike',
    kind,
    side,
    step: f.index,
    before: prev,
    after: next,
    action: a,
    at,
    shooters,
    fog,
    fogNote: fog && !own && kind !== 'air' && !awaiting ? fogNoteOf(f, side, at, kind) : '',
    hits,
    losses,
    tag,
    caption,
    tone: good ? 'good' : 'bad',
    flak,
    reply,
    awaiting,
    cells: [...new Set([at, ...shooters.flatMap((s) => (s.from ? [s.from] : [])), ...losses.filter((l) => l.side === enemy).map((l) => l.at)])],
  };
}

/** Бои патрулей за этот шаг. Зоны видны обеим сторонам, поэтому и бой видят обе. */
function duelsOf(f: Frame): DuelScene[] {
  return (f.next.dogfights ?? []).map(({ own, foe, at, clash }) => {
    const loss = (id: string): Loss => {
      const u = f.prev.units.find((x) => x.id === id)!;
      const after = Math.max(0, f.next.units.find((x) => x.id === id)?.hp ?? 0);
      return { id, side: u.side, title: unitDef(f.prev, u).title, art: unitArt(f.prev, u), at, before: u.hp, after };
    };
    const pair = [loss(own), loss(foe)];
    return {
      type: 'duel',
      side: pair[0].side,
      step: f.index,
      before: f.prev,
      after: f.next,
      cells: [at],
      losses: pair,
      at,
      own: pair[0],
      foe: pair[1],
      clash,
      landed: pair.filter((l) => l.after > 0 && !f.next.units.find((u) => u.id === l.id)?.patrol).map((l) => l.id),
    };
  });
}

function cardOf(f: Frame, viewer: Side): CardScene | null {
  const a = f.action;
  if (a.type !== 'play') return null;
  const side = f.prev.active;
  const cardId = f.prev.cards[side].hand.find((c) => c.uid === a.uid)?.cardId;
  if (!cardId || cardId === 'fireRaid') return null;
  const area = a.target ? tacticArea(f.prev, cardId, a.target) : [];
  // Чужое минное поле остаётся тайной: карту показываем, клетки — нет.
  const cells = side !== viewer && cardId === 'minefield' ? [] : area.length ? area : a.target ? [a.target] : [];
  return {
    type: 'card',
    side,
    step: f.index,
    before: f.prev,
    after: f.next,
    action: a,
    cardId,
    losses: lossesOf(f, viewer),
    cells: cells.filter((k) => side === viewer || f.was.visible.has(k) || f.now.visible.has(k)),
  };
}

/** Что изменилось на местности: укрепления, переправы, стройки — только на видимых клетках. */
function works(f: Frame, viewer: Side): MarchItem[] {
  const side = f.prev.active;
  const out: MarchItem[] = [];
  f.now.map.tiles.forEach((t, i) => {
    const old = f.was.map.tiles[i];
    const at = coordToKey(t.coord);
    if (side !== viewer && !f.now.visible.has(at)) return;
    const built = t.forts.filter((x) => !old.forts.includes(x)).map((x) => FORT_NAMES[x]);
    const gone = old.forts.filter((x) => !t.forts.includes(x)).map((x) => `${FORT_NAMES[x]}: снято`);
    const changes = [...built, ...gone];
    if (t.terrain !== old.terrain) changes.push(t.terrain === 'river' ? 'Переправа взорвана' : TERRAIN[t.terrain].name);
    else if (old.damaged && !t.damaged) changes.push('Восстановлено');
    else if ((t.build?.done ?? 0) > (old.build?.done ?? 0)) changes.push('Стройка');
    if (changes.length)
      out.push({ id: `work-${f.index}-${at}`, side, title: changes.join(', '), art: null, from: null, to: at, text: `на ${at}`, tag: changes[0] });
  });
  return out;
}

function marchOf(frames: Frame[], viewer: Side): MarchScene | null {
  const items = new Map<string, MarchItem>();
  const losses: Loss[] = [];
  for (const f of frames) {
    const side = f.prev.active;
    const own = side === viewer;
    const before = new Map(f.prev.units.map((u) => [u.id, u]));
    for (const u of f.next.units) {
      const old = before.get(u.id);
      if (old && old.at === u.at) {
        const p = u.patrol;
        const flown = (f.action.type === 'patrol' && !!p) || f.action.type === 'land';
        if (flown && 'unitId' in f.action && f.action.unitId === u.id)
          items.set(u.id, {
            id: u.id,
            side: u.side,
            title: unitDef(f.next, u).title,
            art: unitArt(f.next, u),
            from: null,
            to: null,
            text: p ? `патруль: ${patrolName(p)}` : 'сел на аэродром',
          });
        continue;
      }
      const from = old && (own || f.was.visible.has(old.at)) ? old.at : null;
      const to = own || f.now.visible.has(u.at) ? u.at : null;
      if (!from && !to) continue;
      const view = own ? u : (f.now.units.find((x) => x.id === u.id) ?? f.was.units.find((x) => x.id === u.id));
      const past = items.get(u.id);
      const start = past ? past.from : from;
      items.set(u.id, {
        id: u.id,
        side: u.side,
        title: view?.role ? unitDef(f.next, u).title : 'Скрытая рота',
        art: view?.role ? unitArt(f.next, u) : null,
        from: start,
        to,
        text: !old ? `резерв на ${to}` : start && to ? `${start} → ${to}` : to ? `из тумана на ${to}` : `${start} → в туман`,
        tag: !old ? 'Резерв' : undefined,
      });
    }
    if (f.action.type === 'engineer') for (const w of works(f, viewer)) items.set(w.id, w);
    losses.push(...lossesOf(f, viewer));
  }
  // Сам по себе патруль эпизода не стоит: зона и так видна на карте.
  const list = [...items.values()];
  if (!losses.length && !list.some((i) => i.from || i.to)) return null;
  const first = frames[0];
  return {
    type: 'march',
    side: first.prev.active,
    step: first.index,
    before: first.prev,
    after: frames[frames.length - 1].next,
    items: list.sort((a, b) => Number(!(a.from || a.to)) - Number(!(b.from || b.to))),
    losses,
    cells: [...new Set([...list.flatMap((i) => [i.from, i.to]), ...losses.map((l) => l.at)].filter((k): k is string => !!k))],
  };
}

/** Разрезать запись хода на эпизоды. done — ход доигран, в конце нужны итоги. */
export function scenesOf(steps: Step[], viewer: Side, done: boolean): Scene[] {
  const out: Scene[] = [];
  let group: Frame[] = [];
  const flush = () => {
    const march = group.length ? marchOf(group, viewer) : null;
    if (march) out.push(march);
    group = [];
  };
  steps.forEach((s, index) => {
    const pendingAttack = s.action.type === 'attack' && !!s.next.pending;
    // Атака с ответом — один эпизод: он собирается из шага с ответом.
    if (pendingAttack && index < steps.length - 1) return;
    if (s.action.type === 'discard' || s.action.type === 'ready') return;
    const f: Frame = { ...s, index, was: getPlayerView(s.prev, viewer), now: getPlayerView(s.next, viewer) };
    const duels = duelsOf(f);
    if (duels.length) {
      flush();
      out.push(...duels);
      if (s.action.type === 'patrol') return;
    }
    const card = s.action.type === 'play' ? s.prev.cards[s.prev.active].hand.find((c) => c.uid === (s.action as { uid: string }).uid)?.cardId : null;
    const strike = card && card !== 'fireRaid' ? null : strikeOf(f, viewer);
    const scene = strike ?? cardOf(f, viewer);
    if (!scene) {
      // Перемещения разных сторон не смешиваем.
      if (group.length && group[0].prev.active !== s.prev.active) flush();
      group.push(f);
      return;
    }
    flush();
    // Удар, которого зритель не мог видеть: чужой огонь по пустой клетке в тумане.
    if (scene.type === 'strike' && scene.side !== viewer && !f.now.visible.has(scene.at) && !f.was.visible.has(scene.at) && !scene.losses.length) return;
    out.push(scene);
  });
  flush();
  if (done && steps.length) out.push(summaryOf(steps, out, viewer));
  return out;
}

function summaryOf(steps: Step[], scenes: Scene[], viewer: Side): SummaryScene {
  const last = steps[steps.length - 1].next;
  const by = new Map<string, { at: string; side: Side; n: number; dead: number; scene: number }>();
  scenes.forEach((s, i) => {
    for (const l of s.losses) {
      const key = `${l.at}:${l.side}`;
      const m = by.get(key) ?? { at: l.at, side: l.side, n: 0, dead: 0, scene: i };
      m.n += l.before - l.after;
      m.dead += Number(l.after === 0);
      m.scene = i;
      by.set(key, m);
    }
  });
  return {
    type: 'summary',
    side: viewer,
    step: steps.length - 1,
    before: last,
    after: last,
    cells: [],
    losses: scenes.flatMap((s) => s.losses),
    marks: [...by.values()].map((m) => ({ at: m.at, side: m.side, scene: m.scene, text: `${m.dead ? '✕ ' : ''}−${m.n}` })),
  };
}

/** До попадания на поле видно и тех, кто бьёт: выстрелом они себя выдали. */
export function strikeUnits(scene: StrikeScene, view: PlayerView): ViewUnit[] {
  if (scene.awaiting) return view.units;
  const ids = new Set(scene.shooters.filter((s) => s.from).map((s) => s.id));
  const shown = new Map(view.units.map((u) => [u.id, u]));
  for (const u of scene.before.units) {
    if (!ids.has(u.id) || shown.get(u.id)?.role) continue;
    shown.set(u.id, {
      id: u.id,
      side: u.side,
      at: u.at,
      role: u.role,
      hp: u.hp,
      acted: false,
      moved: false,
      battered: u.battered,
      revealed: true,
      reloading: false,
      patrol: null,
    });
  }
  return [...shown.values()];
}

const TITLES = {
  attack: ['Наша атака', 'Атака противника'],
  fire: ['Наш огонь', 'Огонь противника'],
  raid: ['Наш артналёт', 'Артналёт противника'],
  air: ['Наш налёт', 'Налёт противника'],
  card: ['Наша карта', 'Карта противника'],
  march: ['Наши манёвры', 'Манёвры противника'],
  duel: ['Воздушный бой', 'Воздушный бой'],
} as const;

export function sceneTitle(s: Scene, viewer: Side): string {
  if (s.type === 'summary') return 'Итоги хода';
  if (s.type === 'march' && !s.items.some((i) => i.from || i.to)) return 'Конец хода';
  return TITLES[s.type === 'strike' ? s.kind : s.type][s.side === viewer ? 0 : 1];
}

/** Сколько держать эпизод на экране при обычной скорости, мс. */
export function sceneTime(s: Scene): number {
  if (s.type === 'strike') return (s.hits.length ? 3000 : 3600) + Math.min(1800, (s.shooters.length - 1) * 450) + (s.reply ? 900 : 0);
  if (s.type === 'card') return 2800;
  if (s.type === 'duel') return 3600;
  return 2300 + Math.min(1600, s.type === 'march' ? s.items.length * 300 : 0);
}
