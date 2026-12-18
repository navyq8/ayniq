'use strict';

function graphic(data, method, cut) {
  const api = typeof module === 'undefined' ? {compare, paired, percent} : require('./benchmark.js');
  const model = api.compare(data, method, cut);
  const stats = api.paired(api.compare(data, 'stock'), model);
  const title = method === 'v3' ? 'V3 verifier' : 'SSD detector';
  const categories = [
    ['shared', 'Both found', '#67e1bf'],
    ['gained', 'Selection only', '#f9ca66'],
    ['lost', 'Baseline only', '#ff8179'],
    ['neither', 'Both missed', '#61758f']
  ];
  const total = Object.values(stats).reduce((n, a) => n + a, 0);
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 980 426" width="980" height="426" role="img" aria-labelledby="title description">',
    '<title id="title">Which people did the two methods find?</title>',
    '<desc id="description">' + title + ' compared with the stock detector. ' +
      categories.map(([key, label]) => label+' '+stats[key]).join('. ') + '.</desc>',
    '<rect width="980" height="426" rx="18" fill="#0d1b2c"/>',
    '<g font-family="Arial, Helvetica, sans-serif" fill="#f1f5fa">',
    '<g fill="#adbed2" font-size="16" letter-spacing="1.5">',
    '<text x="35" y="42">AYNIQ  /  BOX MATCHES</text>',
    '<text x="943" y="42" text-anchor="end">' + data.images.length + ' IMAGES   ·   ' + total + ' PEOPLE</text></g>',
    '<text x="34" y="87" font-size="31" font-weight="bold">' + title + ' vs. stock SSD</text>',
    '<text x="943" y="85" font-size="20" text-anchor="end" fill="#adbed2">Threshold ' + cut.toFixed(4) + '</text>',
    '<path d="M35 108H945" stroke="#34485f"/>'
  ];
  let i = 0;
  categories.forEach(([key, label, color], row) => {
    for (let j = 0; j < stats[key]; j++, i++) {
      const x = 43 + (i % 24) * 24, y = 140 + Math.floor(i / 24) * 22;
      const outline = key === 'neither';
      svg.push('<circle cx="' + x + '" cy="' + y + '" r="7" ' +
        (outline ? 'fill="none" stroke="' + color + '" stroke-width="1.5"' : 'fill="' + color + '"') + '/>');
    }
    const y = 159 + 52 * row;
    svg.push('<circle cx="673" cy="' + (y - 7) + '" r="7" fill="' + (row === 3 ? 'none' : color) + '" stroke="' + color + '"/>',
      '<text x="697" y="' + y + '" font-size="20">' + label + '</text>',
      '<text x="943" y="' + y + '" text-anchor="end" font-size="24" font-weight="bold">' + stats[key] + '</text>');
  });
  svg.push('<path d="M35 368H945" stroke="#34485f"/>',
    '<text x="35" y="404" font-size="19" fill="#adbed2">Each circle represents one labeled person.</text>',
    '<text x="943" y="404" text-anchor="end" font-size="19">F1  ' + api.percent(model.f1) + '    ·    Extra boxes  ' + model.fp + '</text>',
    '</g></svg>');
  return svg.join('\n') + '\n';
}

if (typeof module !== 'undefined') {
  module.exports = graphic;
  if (require.main === module) {
    const data = require('../results/snapshot.js');
    process.stdout.write(graphic(data, 'v3', data.cuts.v3));
  }
}
