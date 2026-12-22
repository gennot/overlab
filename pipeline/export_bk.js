// Basket NBA: previsioni per le partite dei prossimi giorni -> site/c-basket.json (cifrato come gli altri file c-*.json)
// Partita: se c'è la linea del mercato (DraftKings via ESPN) margine e totale partono da lì, perché nei test è più precisa del
// modello; altrimenti modello squadre con correzione per gli assenti. Giocatori: minuti attesi (con i minuti degli assenti
// ridistribuiti) x produzione per minuto, avversaria e ritmo della partita.
'use strict';
const fs = require('fs'), path = require('path');
const BK = require('../app/bk.js');
const ST = path.join(__dirname, '..', 'store', 'bk'), OUT = path.join(__dirname, '..', 'site');
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(ST, f), 'utf8')); } catch (e) { return d; } };
const now = Date.now(), DAY = 864e5;
const all = Object.values(readJ('nba.json', {})), teams = readJ('nba-teams.json', {}), players = readJ('nba-players.json', {}), inj = readJ('nba-inj.json', { x: {} });
if (!all.length) { console.log('basket: nessun dato'); process.exit(0); }
const G = all.filter(g => g.sc || g.s === 'NS').sort((a, b) => a.d - b.d), FT = G.filter(g => g.s === 'FT' && g.sc);
const F = BK.fit(FT.concat(G.filter(g => g.s !== 'FT')), now, BK.PAR), OF = BK.oppFactors(FT, now, 60), idx = BK.playerIndex(FT), lgT = 2 * F.mu;
const SD = { mM: 13.7, mT: 17.6, dM: 14.2, dT: 18.3 };   // scarti tipo dai test: con la linea del mercato / solo modello
const injOf = t => (inj.x[t] || []).map(r => ({ id: r[0], n: r[1], st: r[2], why: r[3], ret: r[4] }));
const isOut = s => /^out$/i.test(s || ''), isDtd = s => /day-to-day|questionable|doubtful/i.test(s || '');
const logo = l => l ? 'https://a.espncdn.com/combiner/i?img=' + encodeURIComponent(String(l).replace(/^https?:\/\/a\.espncdn\.com/, '')) + '&w=80&h=80' : '';
const head = h => h ? 'https://a.espncdn.com/combiner/i?img=' + encodeURIComponent(String(h).replace(/^https?:\/\/a\.espncdn\.com/, '')) + '&w=96&h=70' : '';
const r1 = x => Math.round(x * 10) / 10;
function teamPlayers(team, g, pace, oppF, injL) {
  const games = (idx.T[team] || []).filter(x => x.d < g.d).slice(-10), ids = {};
  games.forEach(x => x.P.forEach(r => { if (r[0] === team) ids[r[1]] = 1; }));
  const injBy = {}; injL.forEach(i => { if (i.id) injBy[i.id] = i; });
  const L = [];
  Object.keys(ids).forEach(pid => {
    const pj = BK.playerProj(idx, pid, g.d, oppF, pace, BK.PAR); if (!pj || pj.team !== team || pj.games < 3) return;
    const i = injBy[pid]; pj.st = i ? i.st : ''; pj.why = i ? i.why : ''; L.push(pj);
  });
  // minuti di chi è fuori: ridistribuiti agli altri della rotazione (80%, massimo 40 a testa)
  // (solo per chi giocava nelle ultime partite: chi è fuori da tempo è già fuori dalle medie dei compagni)
  const out = L.filter(p => isOut(p.st)), inn = L.filter(p => !isOut(p.st) && p.min >= 6);
  const lost = out.filter(p => p.played >= 2).reduce((s, p) => s + p.min, 0) * 0.7, base = inn.reduce((s, p) => s + p.min, 0);
  inn.forEach(p => { if (isDtd(p.st)) p.min *= 0.85; const add = base ? lost * p.min / base : 0, f = Math.min(38, p.min + add) / p.min; p.min *= f; Object.keys(p.mu).forEach(k => { p.mu[k] *= f; }); });
  return { inn: inn.sort((a, b) => b.min - a.min), out };
}
const up = G.filter(g => g.s !== 'FT' && g.d > now - 4 * 36e5 && g.d < now + 3 * DAY);
const outG = up.map(g => {
  const injH = injOf(g.h), injA = injOf(g.a);
  let P = BK.predict(F, g), src = 'mod', sdM = SD.dM, sdT = SD.dT;
  // correzione per gli assenti (test: -0,09 punti di margine per ogni punto di media dei titolari fuori)
  const tpH = teamPlayers(g.h, g, P.tot / lgT, OF[g.a], injH), tpA = teamPlayers(g.a, g, P.tot / lgT, OF[g.h], injA);
  const missPts = L => L.out.filter(p => p.min >= 16).reduce((s, p) => s + p.mu.pts, 0);
  const dm = -0.09 * (missPts(tpH) - missPts(tpA));
  let m = P.m + dm, tot = P.tot;
  if (g.L && g.L.sp != null && g.L.tot != null) { m = -g.L.sp; tot = g.L.tot; src = 'mkt'; sdM = SD.mM; sdT = SD.mT; }
  const ph = (tot + m) / 2, pa = (tot - m) / 2, pace = tot / lgT;
  // giocatori con il ritmo finale della partita
  const pl = (side, team, opp, injL) => { const T = teamPlayers(team, g, pace, OF[opp], injL);
    return T.inn.slice(0, 11).map(p => [p.id, (players[p.id] && players[p.id].s) || p.n, p.pos, r1(p.min), r1(p.mu.pts), r1(p.mu.reb), r1(p.mu.ast), r1(p.mu.tpm), r1(p.mu.pra), p.st || '', head(players[p.id] && players[p.id].h)]); };
  const lastT = t => (idx.T[t] || []).filter(x => x.d < g.d).slice(-5).map(x => { const me = x.h === t, s = me ? x.sc[0] - x.sc[1] : x.sc[1] - x.sc[0]; return s > 0 ? 'V' : 'S'; }).join('');
  return { id: g.id, d: g.d, s: g.s, sc: g.sc || null, h: g.h, a: g.a, m: r1(m), tot: r1(tot), ph: r1(ph), pa: r1(pa), pH: Math.round(1e3 * BK.phi(m / sdM)) / 1e3, sdM, sdT, src,
    L: g.L || null, b2b: P.b2b, mod: { m: r1(P.m + dm), tot: r1(P.tot) }, fh: lastT(g.h), fa: lastT(g.a),
    P: { h: pl('H', g.h, g.a, injH), a: pl('A', g.a, g.h, injA) },
    inj: { h: injH.filter(i => isOut(i.st) || isDtd(i.st)).map(i => [i.n, i.st, i.why]), a: injA.filter(i => isOut(i.st) || isDtd(i.st)).map(i => [i.n, i.st, i.why]) } };
});
const res = FT.filter(g => g.d > now - 40 * 36e5).map(g => ({ id: g.id, d: g.d, h: g.h, a: g.a, sc: g.sc, per: g.per }));
const T = {}; outG.concat(res).forEach(g => [g.h, g.a].forEach(t => { const x = teams[t] || {}; T[t] = [x.n || t, x.ab || '', logo(x.l), x.s || x.n || t]; }));
const disp = {}; ['pts', 'reb', 'ast', 'tpm', 'pra'].forEach(s => { disp[s] = BK.DISPT[s]; });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'c-basket.json'), JSON.stringify({ t: now, lg: 'NBA', mu: r1(F.mu), games: outG, res, teams: T, disp, bias: BK.BIAS }));
console.log('basket: ' + outG.length + ' partite in programma, ' + res.length + ' risultati recenti, linee del mercato su ' + outG.filter(g => g.src === 'mkt').length);
