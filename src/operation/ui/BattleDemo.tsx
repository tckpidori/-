import { useEffect, useMemo, useState } from 'react';
import { botAction } from '../../bot/bot';
import { applyAction, isAircraft } from '../../engine/game';
import { coordToKey } from '../../engine/map';
import { getPlayerView, type ViewUnit } from '../../engine/vision';
import { CINEMA_SIZE, useCinema } from '../../ui/cinema';
import { FilmOverlay, FilmPanel } from '../../ui/Film';
import { scenesOf, strikeUnits, type Scene, type Step, type StrikeScene } from '../../ui/film';
import { useLayout } from '../../ui/layout';
import { MapBoard } from '../../ui/MapBoard';
import { MapView } from '../../ui/MapView';
import { UnitToken } from '../../ui/UnitToken';
import { newOperation, strike } from '../operation';

/* Показательный бой из меню: несколько эпизодов настоящей партии двух ботов. Сохранение игрока не трогает. */

type Shown = Exclude<Scene, { type: 'summary' }>;
interface Clip {
  title: string;
  scene: Shown;
}

const isStrike = (s: Scene, kind: StrikeScene['kind']): s is StrikeScene => s.type === 'strike' && s.kind === kind;

let ready: Clip[] | null = null;
/** Партия по зерну всегда одна и та же, поэтому считается один раз. */
export function demoClips(): Clip[] {
  if (ready) return ready;
  let battle = strike(newOperation('su', 24, 'air'), ['d0', 'd1'], 'kiev').battle!.state;
  const steps: Step[] = [];
  for (let i = 0; i < 46 && !battle.winner; i++) {
    const action = botAction(battle);
    const next = applyAction(battle, action);
    if (battle.phase !== 'setup') steps.push({ action, prev: battle, next });
    battle = next;
  }
  const scenes = scenesOf(steps, 'attacker', false);
  const wanted: [string, (s: Scene) => boolean][] = [
    ['Артиллерия', (s) => isStrike(s, 'fire') && s.hits.length > 0],
    ['Авианалёт', (s) => isStrike(s, 'air') && s.side === 'attacker' && s.hits.length > 0],
    ['Марш', (s) => s.type === 'march' && s.items.some((x) => x.from && x.to)],
    ['Артналёт', (s) => isStrike(s, 'raid')],
    ['Штурм', (s) => isStrike(s, 'attack') && !s.awaiting],
    // Бой патрулей или перехватчика с прикрытием налёта.
    ['Воздушный бой', (s) => s.type === 'duel' || (isStrike(s, 'air') && s.caption.includes('Воздушный бой'))],
  ];
  const used = new Set<Scene>();
  ready = wanted.flatMap(([title, fits]) => {
    const scene = scenes.find((s) => !used.has(s) && fits(s));
    if (scene) used.add(scene);
    return scene ? [{ title, scene: scene as Shown }] : [];
  });
  return ready;
}

export function BattleDemo({ onClose }: { onClose: () => void }) {
  const layout = useLayout();
  const [clips] = useState(demoClips);
  const [{ n, index }, setShow] = useState({ n: 1, index: 0 });
  const [paused, setPaused] = useState(false);
  const [rate, setRate] = useState(1);
  const [solo, setSolo] = useState<string | null>(null);
  const [hitOf, setHitOf] = useState(0);

  const { scene } = clips[index];
  const hit = hitOf === n;
  const playing = !paused && !solo;
  const stage = hit ? scene.after : scene.before;
  const view = useMemo(() => getPlayerView(stage, 'attacker'), [stage]);
  const units = scene.type === 'strike' && !hit ? strikeUnits(scene, view) : view.units;
  const fogged = useMemo(() => new Set(view.map.tiles.map((t) => coordToKey(t.coord)).filter((k) => !view.visible.has(k))), [view]);
  // Камера наезжает заново на каждый показ, а не на каждый кадр.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const focus = useMemo(() => ({ keys: scene.type === 'strike' ? [...scene.cells, ...scene.flak, ...(scene.fog ? [scene.fog] : [])] : scene.cells, n }), [n]);

  function seek(to: number) {
    setSolo(null);
    setPaused(false);
    setShow((s) => ({ n: s.n + 1, index: Math.max(0, Math.min(clips.length - 1, to)) }));
  }
  function toggle() {
    setSolo(null);
    setPaused(playing);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === ' ') toggle();
      else if (e.key === 'ArrowRight') seek(index + 1);
      else if (e.key === 'ArrowLeft') seek(index - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const canvas = useCinema({
    scene,
    id: `${n}`,
    flip: false,
    quick: false,
    running: playing,
    rate,
    onHit: () => setHitOf(n),
    onEnd: () => seek((index + 1) % clips.length),
  });

  const isPlane = (u: ViewUnit) => !!u.role && isAircraft(stage, { side: u.side, role: u.role });
  return (
    <div className="app app--battle">
      <div className="battle">
        <div className={`shell ${layout.className} has-film demo${playing ? '' : ' is-still'}`}>
          <div className="shell__map">
            <MapView focus={focus} anchor="center">
              <MapBoard
                map={view.map}
                scars={stage.scars}
                fogged={fogged}
                renderContent={(key) => {
                  const here = units.filter((u) => u.at === key);
                  const planes = here.filter(isPlane);
                  const troops = here.filter((u) => !isPlane(u));
                  return (
                    <>
                      {troops.length > 0 && (
                        <span className="tile__units">
                          {troops.map((u) => (
                            <UnitToken key={u.id} sides={view.sides} unit={u} picked={false} />
                          ))}
                        </span>
                      )}
                      {planes.length > 0 && (
                        <span className="tile__air">
                          {planes.map((u) => (
                            <UnitToken key={u.id} sides={view.sides} unit={u} picked={false} air />
                          ))}
                        </span>
                      )}
                    </>
                  );
                }}
              />
              <FilmOverlay key={n} scene={scene} hit={hit} solo={solo} />
              <canvas key={`c${n}`} ref={canvas} className="cinema" width={CINEMA_SIZE} height={CINEMA_SIZE} aria-hidden="true" />
            </MapView>
          </div>
          <div className="shell__top">
            <header className="filmbar">
              <span className="filmbar__time">Показ боя</span>
              <b className="filmbar__title" role="status">
                {clips[index].title}
                <small>
                  {index + 1}/{clips.length}
                </small>
              </b>
              <button type="button" className="btn btn--small filmbar__skip" onClick={onClose}>
                Выйти
              </button>
              <div className="filmbar__ticks" role="group" aria-label="Эпизоды">
                {clips.map((c, i) => (
                  <button
                    key={c.title}
                    type="button"
                    className={`tick tick--${c.scene.side}${i === index ? ' is-now' : i < index ? ' is-past' : ''}`}
                    onClick={() => seek(i)}
                    aria-label={`Эпизод ${i + 1}: ${c.title}`}
                    aria-current={i === index}
                  >
                    <i>{i === index && <b key={n} />}</i>
                  </button>
                ))}
              </div>
            </header>
          </div>
          <section className="shell__dock" aria-label="Разбор эпизода">
            <div className="dock__main">
              <FilmPanel
                demo
                scenes={clips.map((c) => c.scene)}
                index={index}
                viewer="attacker"
                first={clips[0].scene.before}
                hit={hit}
                short={false}
                playing={playing}
                speed={`${rate === 0.5 ? '½' : rate}×`}
                solo={solo}
                onSolo={setSolo}
                onSeek={seek}
                onPlay={toggle}
                onSpeed={() => setRate(rate === 2 ? 0.5 : rate * 2)}
                onClose={onClose}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
