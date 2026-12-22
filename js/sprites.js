// Заглушки арта: пиксели записаны строками. Настоящая графика заменит этот файл, имена спрайтов останутся.
export const PAL = {
  k: '#0b0912', K: '#1b1726', r: '#35101a', R: '#651a24', S: '#9c3030', T: '#d2543c',
  b: '#6f6350', B: '#b9ab84', W: '#ece0ba', y: '#f0a83c', Y: '#ffe9a0', o: '#b8501f',
  g: '#27322f', G: '#46554c', h: '#74846a', v: '#241c36', V: '#43345c', u: '#74588a', p: '#c4a0d8',
  s: '#3c3a48', e: '#7d7a8c', f: '#5a5a40', F: '#8f8c62', x: '#ff4432', c: '#8fd0c0',
};

const M = (rows) => rows.map((r) => r + [...r].reverse().join('')); // зеркалим левую половину

const ART = {
  hero: [
    '.....kkkkkk.....', '....kRRRRSSk....', '...kRRrrrRSSk...', '...kRrkkkkRSk...', '...kRkykykkSk...', '...kRrkkkkRSk...',
    '..kRRRrrrRSSk.k.', '.kRRrRRRRSSSkkyk', '.kRrkRRBRRSkkYyk', '.kRrkRRBRRSkRkBk', '.kBbkRBBBRSkSBWk', '..kk.kRBRRSkkkBk',
    '....kRRBRRSk.kk.', '....kRRRRRSSk...', '...kRRrRRSrSk...', '...kRrrRRrrSk...', '....kkkkkkkk....',
  ],
  kostyak: M([
    '..kkkkk', '.kBBBWW', 'kBBWWWW', 'kBkkBWW', 'kBkxkBk', 'kBBkBBk', '.kBBBBB', '..kWkWk', '..kkkkk', '.kBkkBB', 'kBkBBkB', 'kBk.kkB', 'kWkkBkB', '.k..kBB', '...kBkk', '..kBk..', '..kkk..',
  ]),
  plach: M([
    '.....kkk', '...kkVVu', '..kVVuuu', '..kVukkk', '.kVukeee', '.kVukekk', '.kVukekc', '.kVukeec', '.kVVukek', '..kVVukk', '..kVVVuV', '.kVkVVuV', '.kVkVVuu', 'kVukVVVu', 'kek.kVVV', '.k..kVuV', '...kVVkV', '...kk.kk',
  ]),
  hound: [
    '............kk....', '..kk.......kBWkk..', '.kBk......kBkxBWk.', '.kBk.kkkkkkBBBBBWk', '..kBkBWBBWBkkWkWk.', '..kkBkBkBkBBk.kk..', '...kBkBkBkBk......', '...kBBkkkBBk......', '..kBkk..kBkBk.....', '..kBk...kBk.kBk...', '.kWk.....kWk.kWk..', '.kk......kk...kk..',
  ],
  bloat: M([
    '.....kkkk', '....kfFFF', '....kFkkF', '....kFkxF', '....kfFFk', '...kkkfff', '..kfFkkkk', '.kfFFFFFF', '.kfFhhFFF', 'kfFFhFFFF', 'kfFFFFFrr', 'kfFhFFrRR', 'kfFFFFFrS', 'kffFFFFFr', '.kffFFhFF', '.kkffFFFF', '..kfkffff', '..kFkkkkk', '..kkk....',
  ]),
  psalm: M([
    '......kk', '.....kBB', '....kBBW', '....kBBr', '....kBrr', '....kBBr', '...kkkkk', '...kGkkk', '...kGkxk', '..kkGkkk', '.kGkkGkk', 'kGGhkkGG', 'kGhGGkBr', 'kGhGGkBr', 'kBkGGkBr', 'kkkGGkBr', '..kGGGkr', '..kGhGkr', '.kGGhGkr', '.kkkkkkk',
  ]),
  abbot: M([
    '..................kk', '.................kBB', '................kBBW', '...............kBBWW', '...............kBrBW', '..............kBBrBW', '..............kBrrrS', '..............kBBrBS', '..............kBBrBW', '..............kBBBBW', '.............kkkkkkk', '.............kyoyyoy', '.............kkkkkkk', '............kBBBBBBW', '............kBkkkBBW', '...........kBBkxxkBB', '...........kBBkxxkBk', '...........kBBBkkBBk', '............kBBBBBkB', '............kkBkBkBk', '.....kk.....kkWkWkWk', '....kyYk.kkkrkkBkBkB', '....koyk.krrrrkkkkkk', '.....kk.krRRrrrrkkkk', '....kWBkrRRrrrrrrrkB', '...kkWBkRRrrkrrrrrkB', '..kBkBBkRrrkrrBrrrkB', '.kBBkkkkRrkrrBBrrkBB', '.kBkrRRrrrkrrrBrrkBB', 'kBBkrRrrrkrrrrrrrrkB', 'kBkkrRrrkrrBrrrrrrkB', 'kBk.krrrkrBBrrrrrkBB', 'kBBkkrrkrrrBrrrrrkBB', 'kBWBkkkkrrrrrrrrrrkB', '.kBWBk.krrrkrrrrrrkB', 'kBkBkBkkrrkrrrrrrkBB', 'kBkBkBkkrkrrrkrrrkBB', '.k.k.k.krkrrkrrrrrkB', '.......krrrrkrrkrrkB', '......krrrrkrrrkrrkB', '......krRrrkrrkrrkBB', '.....krRrrkrrrkrrkBB', '.....krrrkkrrkkrrrkB', '.....kkkkkkkkkkkkkkk',
  ]),
  raven: ['..kkk...', '.kKKKk..', 'kykKxKk.', '.kKKKKKk', '..kKVKKk', '..kKKVkk', '...kkkk.', '...k.k..'],
  ravenFly: ['........', '..kkk..k', '.kKKKkKk', 'kykKxKKk', '.kKKKVk.', '..kKKKk.', '...kkkk.', '........'],
  bone: ['.kk..kk.', 'kWWkkBWk', 'kWBBBBWk', '.kBWWBk.', 'kWBBBBWk', 'kWBkkWWk', '.kk..kk.'],
  drop: ['.kk.', 'kSRk', 'kTSk', '.kk.'],
  // ossuary
  skull: ['.kkkkkk.', 'kBBWWBbk', 'kBkkBkkb', 'kBkkBkkb', 'kbBBkBbk', '.kbkbkk.', '.kbbbbk.', '..kkkk..'],
  candleOn: ['kWBk', 'kWBk', 'kWBk', 'kWBk', 'kBbk', 'kkkk'],
  // интерфейс
  hpOn: ['.kkkkk.', '.kWBBk.', '.kWWBk.', '.kWBBk.', '.kWBBk.', '.kWBbk.', '.kWBbk.', 'kkkkkkk', 'kobbbok', 'kkkkkkk'],
  hpOff: ['.......', '.......', '.......', '.......', '.......', '..kkk..', '.kbbbk.', 'kkkkkkk', 'kKsssKk', 'kkkkkkk'],
  cup: [
    '.kkkkkkkkkkkk.', 'kBWWWWWWWWBBbk', 'kBkkkkkkkkkkbk', 'kBk........kbk', 'kBk........kbk', 'kBk........kbk', '.kBk......kbk.', '.kBk......kbk.', '..kBk....kbk..', '...kBkkkkbk...', '....kkBbkk....', '.....kBbk.....', '.....kBbk.....', '...kkBBbbkk...', '..kBWBBBbbbk..', '..kkkkkkkkkk..',
  ],
  tooth: ['.kk.kk.', 'kWWkWBk', 'kWWWWBk', 'kWWWBBk', '.kWkBk.', '.kWkBk.', '..k.k..'],
  pause: ['..........', '..BB..BB..', '..BB..BB..', '..BB..BB..', '..BB..BB..', '..BB..BB..', '..BB..BB..', '..BB..BB..', '..bb..bb..', '..........'],
  // узлы карты, 14×14
  n_fight: ['..............', '.WW........WW.', '.WBb......bBW.', '..bBb....bBb..', '...bBb..bBb...', '....bBbbBb....', '.....bBBb.....', '.....bBBb.....', '....bBbbBb....', '.S.bBb..bBb.S.', '.SSBb....bBSS.', '..SS......SS..', '.bSSS....SSSb.', '.bb........bb.'],
  n_elite: ['.B..........B.', 'BB..........BB', 'BWb........bWB', '.BWBbkkkkbBWB.', '..kBBWWWWBBk..', '..kBBWWWWBBk..', '..kBkkBBkkBk..', '..kBkxkkxkBk..', '..kBBkBBkBBk..', '...kBBkkBBk...', '....kBBBBk....', '....kWkWkk....', '....kkWkWk....', '.....kkkk.....'],
  n_altar: ['......yy......', '.....yYYy.....', '.....yYYy.....', '......WB......', '......WB......', '.kkkkkWBkkkkk.', '.keeeeeeeeesk.', '.kkkkkkkkkkkk.', '...kesRSsek...', '...kesRSsek...', '...kessRsek...', '..kkessssekk..', '..keeeeeeesk..', '..kkkkkkkkkk..'],
  n_shop: ['....kkkkkk....', '.....kbbk.....', '....kyoyok....', '....kkkkkk....', '...kfFFFffk...', '..kfFFFFfffk..', '.kfFFkWkWffok.', '.kfFkWWWWWffk.', '.kfFkWWWWWffk.', '.kfFkWWWWBffk.', '.kffFkWkBffok.', '..kfffkfkfok..', '...kkkkkkkk...', '..............'],
  n_rest: ['......y.......', '.....yy..y....', '..y..yYy.yy...', '..yy.yYYyyy...', '..oyyYYYYyo...', '..oyYYYYYyo...', '...oyYYYyo....', '.kkkkkkkkkkkk.', '.kesesesesesk.', '..kesssssssk..', '...kkkkkkkk...', '...ks....sk...', '..ks......sk..', '..kk......kk..'],
  n_boss: M(['......k', '.....kB', '....kBW', '...kBBr', '..kBBrr', '..kBBBr', '..kkkkk', '..kyoyy', '..kkkkk', '..kBBBB', '..kkxkB', '..kBkBk', '...kBkB', '....kkk']),
  // дары, 12×12
  needle: ['..........WW', '.........WWB', '........WWB.', '.......SWB..', '......SSB...', '.....SSR....', '....SSR.....', '...SSR......', '..SSR...S...', '.SSR...SSS..', '.SR....SRS..', '........R...'],
  pulse: ['............', '..SSS..SSS..', '.STTSSSSSSS.', 'STTSSSSSSSSR', 'STSSSWSSSSSR', 'WWWSWWWSWWWW', 'SSSWWSSWSSSR', '.SSSSSSSSSR.', '..SSSSSSSR..', '...SSSSSR...', '....SSSR....', '.....SR.....'],
  pierce: ['............', '....kkkk....', '...kBWWBk...', '...kBBWBk...', '............', 'SSSSSSSSSWW.', 'RRRRRRRRSWWW', '.........WW.', '...kBBBBk...', '...kbBBbk...', '....kkkk....', '............'],
  ricochet: ['.W........W.', 'WWW......WWW', '.SW......W..', '..S.....S...', '..SS...SS...', '...S...S....', '...SS.SS....', '....S.S.....', '....SSS.....', '.bbbbSbbbbb.', '.BWWBBBWWBB.', '.bbbbbbbbbb.'],
  bleed: ['.....S......', '....STS.....', '....STS.....', '...STSSS....', '..STTSSSS...', '..STSSSSS...', '..SSSSSSR...', '...SSSSR....', '....RRR...S.', '.........STS', '..S......SSR', '.SSR......R.'],
  trail: ['............', '........YY..', '.....y.yYYy.', '....yy.yYYy.', '.y..yYyyYy..', 'yy.yYYyyyo..', 'yYyyYyyoo...', 'oyyyyooo....', '.ooooo..e.e.', '....e.eee.e.', '.eee.e......', 'e...........'],
  haste: ['............', '....eeee....', '...ekkkke...', '..ekkkkkke..', 'V.ekkxkxke..', 'VV.ekkkkke..', '.VVekkkkkke.', 'V.Vekkkkkke.', 'VVVekkkkke..', '.VV.ekkkke..', '..V..ekkkke.', '......eeee..'],
  thirst: ['BBBBBBBBBBBB', 'BSSSSTTSSSSb', '.BSSSSSSSSb.', '.BRSSSSSSRb.', '..BRRSSRRb..', '...BBBBbb...', '.....Bb.....', '.....Bb.....', '.....Bb.....', '...BBBbbb...', '..BBWWBbbb..', '............'],
  harvest: ['...SSSSSS...', '..S......S..', '.S..SSSS..S.', 'S..S....S..S', 'S.S..TT..S.S', 'S.S.TWWT.S.S', 'S.S.TWWT.S.S', 'S.S..TT..S.S', 'S..S....S..S', '.S..SSSS..S.', '..S......S..', '...SSSSSS...'],
  pull: ['.S..........', 'STS......S..', 'SSS.....SSS.', '.R..e.e.SSR.', '.....e.e.R..', '...e.kkk....', '....kBBWk...', '.SS.kBBWWk..', 'STSS.kBBBWk.', 'SSSR.kbBBBk.', '.RR...kbbk..', '.......kk...'],
  step: ['....kkkk....', '...kfFFFk...', '...kfFFFk...', '...kfFFFk...', 'W..kfFFFk...', '.WWkfFFFkk..', 'W..kfFFFFFkk', '.WWkfFFFFFFk', 'W..kkkkkkkkk', '...kbbkkbbbk', '...kkkk.kkkk', '............'],
  bones: ['.WW.........', 'WWBW........', '.WBBW..eee..', '..WBBW....e.', '...WBWW....e', '.e..WWBW...e', 'e...WW.WW..e', 'e....WWBW...', '.e....WBBW..', '..eee..WBBW.', '........WBWW', '.........WW.'],
  triad: ['.....WW.....', '.....WW.....', 'W....SS....W', 'WW...SS...WW', '.WS..SS..SW.', '.SS..SS..SS.', '..SS.SS.SS..', '..RS.SS.SR..', '...RSSSSR...', '....RSSR....', '.....RR.....', '............'],
  burst: ['.y...o...y..', '..y.....y...', '....SS.SS...', '.oSSTSSSSSo.', '..SThSSSkS..', '..SSSSkkSR..', '.y.SSkhSR.y.', '....SSSR....', '...o.SR.o...', '..y..R...y..', '.o.......o..', '............'],
  wrath: ['......x.....', '.....xx.....', '....xyx.....', '....xyyx....', '...xyYyx....', '...xyYYyx...', '....xyyx....', '.....kk.....', '....WWBb....', '...WWBBBb...', '..kWBBBBbk..', '..kkkkkkkk..'],
  raven_i: ['............', '....VVVV....', '...VVVVVV...', '.yyVVxVVVV..', 'yyyVVVVVVVV.', '..yVVVVVVVVV', '....VVuVVVVV', '....VVVuVVVV', '.....VVVuVV.', '......VVVVVV', '......y.y.VV', '.....yy.yy..'],
  communion: ['.....y......', '....yYy.....', '....yYy.....', '.....W......', '....WWB.....', 'BB..WWB...bb', 'BSSSWWBSSSSb', '.BSSSSSSSSb.', '..BRSSSSRb..', '....BBbb....', '.....Bb.....', '...BBBbbb...'],
  veil: ['e...........', '.e...kkkk...', '..e.kFFfk.W.', '....kFFfkWW.', 'eeeSSSSSSW..', '....kFFWk...', '.eSSSSWSSS..', '....kWWfk...', '...WWFFfk...', '..WWkFFfk...', '.WW.kkkkk...', '............'],
};

export const SPR = {};

function draw(rows, color) {
  const c = document.createElement('canvas');
  c.width = Math.max(...rows.map((r) => r.length));
  c.height = rows.length;
  const g = c.getContext('2d');
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    if (!PAL[ch]) throw new Error(`нет цвета ${ch}`);
    g.fillStyle = color || PAL[ch];
    g.fillRect(x, y, 1, 1);
  }));
  return c;
}

export function loadSprites() {
  for (const [name, rows] of Object.entries(ART)) {
    const w = rows[0].length;
    const bad = rows.findIndex((r) => r.length !== w);
    if (bad >= 0) throw new Error(`${name}: строка ${bad} длиной ${rows[bad].length}, ждали ${w}`);
    SPR[name] = { img: draw(rows), white: draw(rows, '#ffe9d8'), gold: draw(rows, '#f0a83c'), w, h: rows.length, eyes: [] };
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === 'x' || (ch === 'c' && name === 'plach')) SPR[name].eyes.push([x, y, PAL[ch]]); }));
  }
}

const urls = new Map();
/** Спрайт как картинка для DOM-меню. */
export function iconUrl(name) {
  const key = SPR[`${name}_i`] ? `${name}_i` : name;
  if (!urls.has(key)) urls.set(key, SPR[key].img.toDataURL());
  return urls.get(key);
}
