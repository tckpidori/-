import { newGame, type GameState } from './game';

/** Партия для тестов правил: ясная погода и пустые руки, чтобы карты и погода не вмешивались. */
export function calmGame(): GameState {
  const s = newGame();
  s.weather = 'clear';
  s.cards.attacker.hand = [];
  s.cards.defender.hand = [];
  return s;
}
