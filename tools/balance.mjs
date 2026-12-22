// node tools/balance.mjs [сколько забегов]: играет бот, на всех ядрах сразу
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { playRun } from './bot.mjs';

const slim = (r) => ({ win: r.win, log: r.log, killer: r.killer, time: r.run.time });

if (!isMainThread) {
  parentPort.postMessage(workerData.map((seed) => slim(playRun(seed, 0.5))));
} else {
  const n = +process.argv[2] || 100, k = availableParallelism();
  const parts = Array.from({ length: k }, (_, p) => Array.from({ length: n }, (_, i) => i + 1).filter((i) => i % k === p));
  const res = (await Promise.all(parts.map((seeds) => new Promise((ok, fail) => {
    new Worker(fileURLToPath(import.meta.url), { workerData: seeds }).on('message', ok).on('error', fail);
  })))).flat();
  report(res, n);
}

function report(res, n) {
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const wins = res.filter((r) => r.win);
  console.log(`побед ${wins.length}/${n}, время боёв в победном забеге ${(avg(wins.map((r) => r.time)) / 60).toFixed(1)} мин`);
  console.log('ряд  тип    комнат  сек   потеряно свечей  смертей');
  const all = res.flatMap((r) => r.log.map((l, i) => ({ ...l, died: !r.win && i === r.log.length - 1 })));
  for (let row = 0; row < 10; row++)
    for (const type of ['fight', 'elite', 'boss']) {
      const l = all.filter((x) => x.row === row && x.type === type);
      if (l.length) console.log(`${row}    ${type}  ${String(l.length).padStart(5)}  ${avg(l.map((x) => x.t)).toFixed(0).padStart(4)}  ${avg(l.map((x) => x.lost)).toFixed(2).padStart(8)}  ${String(l.filter((x) => x.died).length).padStart(12)}`);
    }
  const by = {};
  for (const r of res) if (!r.win) by[r.killer] = (by[r.killer] || 0) + 1;
  console.log('убийцы', by);
}
