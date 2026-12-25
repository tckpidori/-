export type Side = 'attacker' | 'defender';

export const SIDES: readonly Side[] = ['attacker', 'defender'];

export type TerrainId =
  | 'field'
  | 'forest'
  | 'village'
  | 'city'
  | 'ruins'
  | 'height'
  | 'swamp'
  | 'river'
  | 'bridge'
  | 'pontoon'
  | 'station'
  | 'command'
  | 'hq'
  | 'airfield';

/** Как техника обходится с местностью. */
export type VehicleAccess =
  | 'free' // заходит свободно
  | 'stop' // заходит с остановкой
  | 'withInfantry' // только вместе с пехотой (или если там уже своя пехота), с остановкой
  | 'no'; // не заходит

export interface TerrainDef {
  id: TerrainId;
  name: string;
  /** Вместимость для наземных юнитов. 0 — непроходима. */
  capacity: number;
  /** Бонус обороны клетки (один раз на клетку, если есть пехота или орудие). */
  defenseBonus: number;
  /** Укрытие от огня и авиации (вычитается из урона). */
  cover: number;
  /** Закрытая местность скрывает юнитов. */
  closed: boolean;
  /** Модификатор атаки техники, атакующей В эту клетку. */
  vehicleAttackMod: number;
  vehicleAccess: VehicleAccess;
  /** Доход снабжения владельцу, если клетка снабжена. */
  income: number;
  /** Короткое правило для подсказки. */
  note: string;
}

/** Координата клетки: столбец 0..7 (A..H), ряд 0..7 (1..8). */
export interface Coord {
  col: number;
  row: number;
}

export type FortId = 'trench' | 'bunker' | 'mines' | 'obstacle';

export interface Tile {
  coord: Coord;
  terrain: TerrainId;
  owner: Side | null;
  keyPoint: boolean;
  /** Укрепления на клетке (6.6). Мины видит только владелец. */
  forts: FortId[];
  /** КП, станция или аэродром разрушены (тяжёлый огонь, бомбардировщики). */
  damaged?: boolean;
  /** Аэродром чинится сам: сколько своих ходов осталось (ночной ход — за 2). */
  repair?: number;
  /** Река на месте взорванного моста: сапёры могут его восстановить. */
  blownBridge?: boolean;
  /** Стройка сапёров: понтон или полевой аэродром, сделано шагов (по 1 инженерному приказу). */
  build?: { what: 'pontoon' | 'airfield'; side: Side; done: number };
}

export type AirfieldKind = 'main' | 'city' | 'field';

export interface AirfieldDef {
  at: string; // например "E1"
  kind: AirfieldKind;
  capacity: number;
  /** Для городского аэродрома — клетки города, от которых он зависит. */
  cityTiles?: string[];
}

export type UnitKind = 'infantry' | 'gun' | 'vehicle' | 'artillery' | 'aircraft' | 'decoy';

export interface UnitDef {
  id: string;
  name: string;
  kind: UnitKind;
  cost: number;
  /** Атака наземным боем. null — юнит не атакует. */
  attack: number | null;
  defense: number;
  hp: number;
  move: number;
  /** Артиллерия. */
  fire?: number;
  range?: number;
  support?: number;
  heavy?: boolean;
  rocket?: boolean;
  /** Авиация. */
  strike?: number;
  radius?: number;
  airRole?: 'fighter' | 'attack' | 'bomber' | 'recon';
  /** Особые свойства для движка. */
  traits?: UnitTrait[];
  /** Текст правил на карте (русский). */
  text: string;
  /** Имя файла иллюстрации без расширения. */
  art: string;
}

export type UnitTrait =
  | 'assault' // +2 атаки в город/руины/деревню
  | 'recon' // обзор +1, вскрывает соседние закрытые клетки
  | 'engineer' // инженерные приказы, проходит мины
  | 'antitank' // +RULES.combat.antitank обороны клетки против атаки с техникой
  | 'antiair'; // бьёт самолёты в RULES.flakRadius клетках вокруг

export type CardType = 'unit' | 'tactic' | 'reaction';

export interface CardDef {
  id: string;
  type: CardType;
  name: string;
  cost: number;
  /** Что делает карта — в двух-трёх словах, для самой карточки в руке. */
  short?: string;
  text: string;
  /** Для карт-юнитов. */
  unitId?: string;
  /** Для тактик и реакций — ключ схемы-иллюстрации. */
}
