// Basket (NBA) dai dati pubblici di ESPN, gratuiti e senza chiave.
// Salva in store/bk/: partite (risultato, parziali, statistiche di squadra, tabellino dei giocatori, linee del mercato),
// squadre, infortuni. Primo giro: la stagione scorsa e quella in corso; poi solo i giorni recenti e i prossimi.
// Le leghe europee (Eurolega, Serie A, Liga ACB) ESPN le elenca ma senza partite: non sono disponibili gratis.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'store', 'bk'), DAY = 864e5;
const SB = 'https://site.api.espn.com/apis/site/v2/sports/basketball';
const LEAGUES = [{ lg: 'nba', slug: 'nba', seasons: [['2025-10-21', '2026-06-22'], ['2026-10-20', '2027-06-25']] }];
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { return d; } };
const writeJ = (f, v) => { fs.mkdirSync(ROOT, { recursive: true }); fs.writeFileSync(path.join(ROOT, f), JSON.stringify(v)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), t0 = Date.now();
const ymd = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
let nReq = 0;
async function get(url) {
  for (let k = 0; k < 3; k++) {
    try { nReq++; const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (OverLab)', accept: 'application/json' } }); if (r.status === 400 || r.status === 404) return null; if (r.ok) return await r.json(); } catch (e) { }
    await sleep(700 * (k + 1));
  }
  return null;
}
const num = v => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
const mk = s => { const m = String(s || '').split('-'); return [num(m[0]), num(m[1])]; };
function status(t) {
  const n = (t && t.name) || '';
  if (t && t.completed) return /POSTPON/.test(n) ? 'PST' : /CANCEL/.test(n) ? 'CANC' : 'FT';
  if (/POSTPON/.test(n)) return 'PST'; if (/CANCEL/.test(n)) return 'CANC';
  if (t && t.state === 'in') return 'LIVE';
  return 'NS';
}
function parseEvent(e, teams) {
  const c = (e.competitions || [])[0]; if (!c) return null;
  const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away'); if (!H || !A) return null;
  [H, A].forEach(x => { const t = x.team || {}; if (t.id) teams[t.id] = { n: t.displayName || t.name, ab: t.abbreviation || '', s: t.shortDisplayName || t.name || '', l: t.logo || '' }; });
  const s = status((c.status || e.status || {}).type);
  const g = { id: String(e.id), d: Date.parse(e.date), h: String(H.team.id), a: String(A.team.id), s, se: e.season && e.season.year, st: e.season && e.season.type };
  if (s !== 'NS' && H.score != null && H.score !== '') g.sc = [num(H.score), num(A.score)];
  if (s === 'FT') {
    const ls = x => (x.linescores || []).map(q => num(q.value));
    g.ls = [ls(H), ls(A)]; g.per = Math.max(g.ls[0].length, 4);
    const st = x => { const a = {}; (x.statistics || []).forEach(q => { a[q.name] = num(q.displayValue); }); return { fgm: a.fieldGoalsMade, fga: a.fieldGoalsAttempted, tpm: a.threePointFieldGoalsMade, tpa: a.threePointFieldGoalsAttempted, ftm: a.freeThrowsMade, fta: a.freeThrowsAttempted, reb: a.rebounds, ast: a.assists }; };
    g.H = st(H); g.A = st(A);
  }
  const o = (c.odds || [])[0]; if (o && (o.spread != null || o.overUnder != null)) g.L = { sp: o.spread != null ? num(o.spread) : null, tot: o.overUnder != null ? num(o.overUnder) : null, det: o.details || '' };
  return g;
}
// tabellino: [squadra, giocatore, nome, ruolo, titolare, min, pts, reb, ast, 3pm, 3pa, fgm, fga, ftm, fta, oreb, stl, blk, tov, pf, +/-]
function parseBox(j, g, players) {
  const bx = j.boxscore || {}, P = [], T = {};
  (bx.players || []).forEach(t => {
    const team = String(t.team && t.team.id), st = (t.statistics || [])[0]; if (!st) return;
    const L = st.names || st.labels || [], ix = n => L.indexOf(n);
    (st.athletes || []).forEach(a => {
      if (!a.athlete || a.didNotPlay || !a.stats || !a.stats.length) return;
      const v = a.stats, gv = n => v[ix(n)], min = num(gv('MIN')); if (!(min > 0)) return;
      const fg = mk(gv('FG')), tp = mk(gv('3PT')), ft = mk(gv('FT')), id = String(a.athlete.id);
      const pos = (a.athlete.position && a.athlete.position.abbreviation) || '';
      players[id] = { n: a.athlete.displayName, s: a.athlete.shortName || a.athlete.displayName, pos, t: team, j: a.athlete.jersey || '', h: a.athlete.headshot && a.athlete.headshot.href || (players[id] && players[id].h) || '' };
      P.push([team, id, a.athlete.shortName || a.athlete.displayName, pos, a.starter ? 1 : 0, min, num(gv('PTS')), num(gv('REB')), num(gv('AST')), tp[0], tp[1], fg[0], fg[1], ft[0], ft[1], num(gv('OREB')), num(gv('STL')), num(gv('BLK')), num(gv('TO')), num(gv('PF')), num(gv('+/-'))]);
    });
  });
  (bx.teams || []).forEach(t => { const a = {}; (t.statistics || []).forEach(q => { a[q.name] = q.displayValue; }); T[String(t.team && t.team.id)] = { orb: num(a.offensiveRebounds), drb: num(a.defensiveRebounds), tov: num(a.totalTurnovers || a.turnovers), stl: num(a.steals), blk: num(a.blocks), pf: num(a.fouls) }; });
  if (P.length) g.P = P;
  if (T[g.h] && T[g.a]) g.B = [T[g.h], T[g.a]];
  const pc = (j.pickcenter || [])[0];
  if (pc && (pc.spread != null || pc.overUnder != null)) g.L = { sp: pc.spread != null ? num(pc.spread) : null, tot: pc.overUnder != null ? num(pc.overUnder) : null, mlH: pc.homeTeamOdds && pc.homeTeamOdds.moneyLine != null ? num(pc.homeTeamOdds.moneyLine) : null, mlA: pc.awayTeamOdds && pc.awayTeamOdds.moneyLine != null ? num(pc.awayTeamOdds.moneyLine) : null, det: pc.details || '' };
  g.det = P.length ? 1 : -1;
}
(async () => {
  for (const L of LEAGUES) {
    const games = readJ(L.lg + '.json', {}), teams = readJ(L.lg + '-teams.json', {}), players = readJ(L.lg + '-players.json', {}), st = readJ(L.lg + '-state.json', {});
    // giorni da leggere: al primo giro tutte le stagioni; poi dal giorno prima dell'ultimo completo fino a 7 giorni avanti
    const days = [];
    L.seasons.forEach(([a, b]) => { for (let t = Date.parse(a); t <= Math.min(Date.parse(b), now + 7 * DAY); t += DAY) { const d = ymd(t); if (!st.ok || !st.ok[d] || t > now - 3 * DAY) days.push(d); } });
    st.ok = st.ok || {};
    let nEv = 0, nNew = 0, nFin = 0;
    for (const d of days) {
      if (Date.now() - t0 > 13 * 6e4) break;
      const j = await get(SB + '/' + L.slug + '/scoreboard?dates=' + d + '&limit=100'); await sleep(90);
      if (!j) continue;
      (j.events || []).forEach(e => { const g = parseEvent(e, teams); if (!g) return; const o = games[g.id]; nEv++;
        if (!o) nNew++; if (g.s === 'FT' && (!o || o.s !== 'FT')) nFin++;
        games[g.id] = Object.assign(o || {}, g, o && o.P && g.s === 'FT' ? { P: o.P, B: o.B, det: o.det, L: o.L || g.L } : {}); });
      const t = Date.parse(d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6) + 'T12:00:00Z');
      if (t < now - 2 * DAY) st.ok[d] = 1;
    }
    // tabellini: partite finite senza giocatori (prima le più recenti) e partite delle prossime 30 ore (linee e infortuni)
    const need = Object.values(games).filter(g => (g.s === 'FT' && !g.det) || (g.s === 'NS' && g.d > now - 36e5 && g.d < now + 30 * 36e5)).sort((a, b) => b.d - a.d);
    let nSum = 0; const MAX = +(process.env.BK_MAX || 700);
    for (const g of need) {
      if (nSum >= MAX || Date.now() - t0 > 15 * 6e4) break;
      const j = await get(SB + '/' + L.slug + '/summary?event=' + g.id); nSum++; await sleep(80);
      if (!j) continue;
      if (g.s === 'FT') parseBox(j, g, players);
      else { const pc = (j.pickcenter || [])[0]; if (pc && (pc.spread != null || pc.overUnder != null)) g.L = { sp: pc.spread != null ? num(pc.spread) : null, tot: pc.overUnder != null ? num(pc.overUnder) : null, mlH: pc.homeTeamOdds && pc.homeTeamOdds.moneyLine != null ? num(pc.homeTeamOdds.moneyLine) : null, mlA: pc.awayTeamOdds && pc.awayTeamOdds.moneyLine != null ? num(pc.awayTeamOdds.moneyLine) : null, det: pc.details || '' }; }
    }
    // infortuni (tutte le squadre in una richiesta)
    const ij = await get(SB + '/' + L.slug + '/injuries'), inj = { t: now, x: {} };
    ((ij && ij.injuries) || []).forEach(t => { const team = String(t.id); inj.x[team] = (t.injuries || []).map(i => { const a = i.athlete || {}, href = ((a.links || [])[0] || {}).href || '', m = href.match(/\/id\/(\d+)/);
      return [m ? m[1] : '', a.displayName || '', i.status || '', ((i.details || {}).type || '') + ((i.details || {}).detail ? ' (' + i.details.detail + ')' : ''), (i.details || {}).returnDate || '', i.date || '']; }); });
    if (ij) writeJ(L.lg + '-inj.json', inj);
    writeJ(L.lg + '.json', games); writeJ(L.lg + '-teams.json', teams); writeJ(L.lg + '-players.json', players); writeJ(L.lg + '-state.json', st);
    const nP = Object.values(games).filter(g => g.P).length;
    console.log('::notice::basket ' + L.lg + ': ' + days.length + ' giorni letti, partite ' + nEv + ' (nuove ' + nNew + ', finite ora ' + nFin + '), tabellini ' + nSum + ' (in archivio ' + nP + ' su ' + Object.values(games).filter(g => g.s === 'FT').length + '), infortuni ' + Object.keys(inj.x).length + ' squadre, richieste ' + nReq + ', ' + Math.round((Date.now() - t0) / 1000) + ' s');
  }
})().catch(e => { console.log('errore basket: ' + (e && e.stack || e)); process.exitCode = 0; });
