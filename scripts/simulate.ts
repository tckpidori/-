import { playGame, summarize, type GameResult } from '../src/bot/simulate';

/* npm run simulate -- --games 200 --seed 1 [--days 15] */

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
}

const games = arg('games', 200);
const seed = arg('seed', 1);
const days = arg('days', 15);
const started = Date.now();
const results: GameResult[] = [];
for (let i = 0; i < games; i++) {
  results.push(playGame({ seed: seed + i, days }));
  if (process.stdout.isTTY) process.stdout.write(`\r${i + 1}/${games}`);
}
if (process.stdout.isTTY) process.stdout.write('\n');
console.log(summarize(results));
console.log(`Время: ${((Date.now() - started) / 1000).toFixed(1)} с`);
if (results.some((r) => r.error)) process.exitCode = 1;
