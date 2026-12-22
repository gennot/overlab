// Modello basket (NBA): forza delle squadre e produzione dei giocatori.
// Squadre: punti segnati = media di lega + attacco della squadra - difesa dell'avversaria +/- vantaggio del campo,
// stimati con minimi quadrati pesati (partite recenti più importanti) e tirati verso la media (stagioni nuove, poche partite).
// Margine e totale seguono una normale con scarto tarato sui test. Giocatori: minuti attesi x produzione per minuto,
// corretti per l'avversaria (quanto concede in quella voce) e per il ritmo della partita; assenti dagli infortuni.
(function (root) {
  'use strict';
  var DAY = 864e5;
  var PAR = { half: 60, ridge: 8, halfMu: 10, hca: null, sdM: 12.6, sdT: 18.4, b2b: -1, halfP: 40, kMin: 120, missK: 0.35 };
  function wOf(t, d, half) { return Math.pow(0.5, (t - d) / DAY / half); }
  // giorni di riposo prima di ogni partita (per squadra)
  function restMap(games) {
    var last = {}, out = {};
    games.slice().sort(function (a, b) { return a.d - b.d; }).forEach(function (g) {
      [g.h, g.a].forEach(function (t) { out[g.id + '|' + t] = last[t] ? Math.round((g.d - last[t]) / DAY) : 9; last[t] = g.d; });
    });
    return out;
  }
  // squadre
  function fit(games, t, par) {
    par = par || PAR;
    var G = games.filter(function (g) { return g.s === 'FT' && g.sc && g.d < t && g.d > t - 500 * DAY; });
    var w = G.map(function (g) { return wOf(t, g.d, par.half); });
    var sw = 0, sp = 0, sh = 0; G.forEach(function (g, i) { sw += w[i]; sp += w[i] * (g.sc[0] + g.sc[1]) / 2; sh += w[i] * (g.sc[0] - g.sc[1]); });
    var mu = sw ? sp / sw : 112, hca = par.hca != null ? par.hca : (sw ? sh / sw : 2.5);
    // livello dei punti più reattivo (si segna di più o di meno nel corso della stagione): media delle ultime settimane
    if (par.halfMu) { var s2 = 0, w2 = 0; G.forEach(function (g) { var ww = wOf(t, g.d, par.halfMu); s2 += ww * (g.sc[0] + g.sc[1]) / 2; w2 += ww; }); if (w2 > 3) mu = (s2 + 3 * mu) / (w2 + 3); }
    var O = {}, D = {}, teams = {};
    G.forEach(function (g) { teams[g.h] = 1; teams[g.a] = 1; });
    Object.keys(teams).forEach(function (k) { O[k] = 0; D[k] = 0; });
    for (var it = 0; it < 30; it++) {
      var nO = {}, dO = {}, nD = {}, dD = {};
      G.forEach(function (g, i) {
        var wi = w[i], ph = g.sc[0] - mu - hca / 2, pa = g.sc[1] - mu + hca / 2;
        nO[g.h] = (nO[g.h] || 0) + wi * (ph + D[g.a]); dO[g.h] = (dO[g.h] || 0) + wi;
        nO[g.a] = (nO[g.a] || 0) + wi * (pa + D[g.h]); dO[g.a] = (dO[g.a] || 0) + wi;
        nD[g.a] = (nD[g.a] || 0) + wi * (O[g.h] - ph); dD[g.a] = (dD[g.a] || 0) + wi;
        nD[g.h] = (nD[g.h] || 0) + wi * (O[g.a] - pa); dD[g.h] = (dD[g.h] || 0) + wi;
      });
      Object.keys(teams).forEach(function (k) { O[k] = (nO[k] || 0) / ((dO[k] || 0) + par.ridge); D[k] = (nD[k] || 0) / ((dD[k] || 0) + par.ridge); });
      var mo = 0, md = 0, n = 0; Object.keys(teams).forEach(function (k) { mo += O[k]; md += D[k]; n++; });
      Object.keys(teams).forEach(function (k) { O[k] -= mo / n; D[k] -= md / n; });
    }
    return { mu: mu, hca: hca, O: O, D: D, t: t, par: par, rest: restMap(games), n: G.length };
  }
  function phi(x) { var t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
  // previsione di una partita; adj: punti da togliere/aggiungere per gli assenti {h, a}
  function predict(F, g, adj) {
    var par = F.par, oh = F.O[g.h] || 0, dh = F.D[g.h] || 0, oa = F.O[g.a] || 0, da = F.D[g.a] || 0;
    var ph = F.mu + F.hca / 2 + oh - da, pa = F.mu - F.hca / 2 + oa - dh;
    var rh = F.rest[g.id + '|' + g.h], ra = F.rest[g.id + '|' + g.a];
    if (rh === 1) { ph += par.b2b / 2; pa -= par.b2b / 2; }
    if (ra === 1) { pa += par.b2b / 2; ph -= par.b2b / 2; }
    if (adj) { ph += adj.h || 0; pa += adj.a || 0; }
    var m = ph - pa, tot = ph + pa;
    return { ph: ph, pa: pa, m: m, tot: tot, pH: phi(m / par.sdM), sdM: par.sdM, sdT: par.sdT, b2b: [rh === 1, ra === 1] };
  }
  function pMargin(P, line) { return 1 - phi((line - P.m) / P.sdM); }            // P(margine casa > line)
  function pTotal(P, line) { return 1 - phi((line - P.tot) / P.sdT); }           // P(totale > line)
  function pTeam(P, side, line) { var mu = side === 'H' ? P.ph : P.pa, sd = P.sdT * 0.62; return 1 - phi((line - mu) / sd); }

  // giocatori: storia per giocatore dalle partite con tabellino
  // riga: [squadra, id, nome, ruolo, titolare, min, pts, reb, ast, 3pm, 3pa, fgm, fga, ftm, fta, oreb, stl, blk, tov, pf, +/-]
  var ST = { pts: 6, reb: 7, ast: 8, tpm: 9, stl: 16, blk: 17, tov: 18 };
  function playerIndex(games) {
    var P = {}, T = {};
    games.forEach(function (g) {
      if (!g.P || g.s !== 'FT') return;
      g.P.forEach(function (r) { (P[r[1]] = P[r[1]] || []).push({ d: g.d, g: g.id, t: r[0], st: r[4], min: r[5], v: r }); });
      [g.h, g.a].forEach(function (tm) { (T[tm] = T[tm] || []).push(g); });
    });
    Object.keys(P).forEach(function (k) { P[k].sort(function (a, b) { return a.d - b.d; }); });
    Object.keys(T).forEach(function (k) { T[k].sort(function (a, b) { return a.d - b.d; }); });
    return { P: P, T: T };
  }
  // quanto concede ogni squadra (per minuto, tutti gli avversari) rispetto alla media: fattore per voce
  function oppFactors(games, t, half) {
    var acc = {}, lg = {};
    games.forEach(function (g) {
      if (!g.P || g.s !== 'FT' || g.d >= t || g.d < t - 240 * DAY) return;
      var w = wOf(t, g.d, half || 60), s = {}; s[g.h] = {}; s[g.a] = {};
      g.P.forEach(function (r) { var o = r[0] === g.h ? g.a : g.h; Object.keys(ST).forEach(function (k) { s[o][k] = (s[o][k] || 0) + r[ST[k]]; }); });
      [g.h, g.a].forEach(function (o) { var A = acc[o] = acc[o] || { w: 0 }; A.w += w; Object.keys(ST).forEach(function (k) { A[k] = (A[k] || 0) + w * (s[o][k] || 0); lg[k] = (lg[k] || 0) + w * (s[o][k] || 0); }); lg.w = (lg.w || 0) + w; });
    });
    var F = {};
    Object.keys(acc).forEach(function (o) { var A = acc[o]; F[o] = {}; Object.keys(ST).forEach(function (k) { var m = lg[k] / lg.w, kk = 6; F[o][k] = ((A[k] || 0) + kk * m) / ((A.w + kk) * m); }); });
    return F;
  }
  // previsione di un giocatore: minuti, voci attese (pts, reb, ast, tpm, ...)
  function playerProj(idx, pid, t, opp, pace, par, outList) {
    par = par || PAR;
    var H = (idx.P[pid] || []).filter(function (x) { return x.d < t; });
    if (!H.length) return null;
    var last = H.slice(-10), team = H[H.length - 1].t;
    // minuti: media pesata delle ultime partite giocate (le più recenti contano di più)
    var sw = 0, sm = 0; last.forEach(function (x, i) { var w = Math.pow(0.82, last.length - 1 - i); sw += w; sm += w * x.min; });
    var mins = sm / sw;
    // ha giocato le ultime partite della squadra? se è fuori da tempo, minuti ridotti
    var TG = (idx.T[team] || []).filter(function (g) { return g.d < t; }).slice(-5), played = TG.filter(function (g) { return H.some(function (x) { return x.g === g.id; }); }).length;
    if (TG.length >= 3 && played === 0) mins *= 0.5;
    var rates = {}, w2 = 0, mn = 0, acc = {};
    H.slice(-40).forEach(function (x) { var w = wOf(t, x.d, par.halfP); w2 += w; mn += w * x.min; Object.keys(ST).forEach(function (k) { acc[k] = (acc[k] || 0) + w * x.v[ST[k]]; }); });
    var LG = { pts: 0.47, reb: 0.19, ast: 0.11, tpm: 0.05, stl: 0.034, blk: 0.022, tov: 0.06 };
    Object.keys(ST).forEach(function (k) { rates[k] = ((acc[k] || 0) + par.kMin * LG[k]) / (mn + par.kMin); });
    var out = { id: pid, team: team, n: H[H.length - 1].v[2], pos: H[H.length - 1].v[3], min: mins, games: H.length, played: played, mu: {} };
    var bi = binOf(mins);
    Object.keys(ST).forEach(function (k) { var f = opp && opp[k] ? Math.pow(opp[k], 0.7) : 1, pc = k === 'pts' || k === 'ast' || k === 'tpm' ? pace : Math.sqrt(pace); out.mu[k] = mins * rates[k] * f * pc * (BIAS[k] ? BIAS[k][bi] : 1); });
    out.mu.pra = out.mu.pts + out.mu.reb + out.mu.ast;
    return out;
  }
  // fasce di minuti attesi: 0-16, 16-24, 24-30, 30+
  function binOf(min) { return min < 16 ? 0 : min < 24 ? 1 : min < 30 ? 2 : 3; }
  // correzioni stabili nei test di due stagioni (rimbalzi dei titolari un po' sovrastimati, panchina un po' sottostimata)
  var BIAS = { reb: [1.1, 1, 0.975, 0.95], tpm: [1.12, 1.02, 1, 1] };
  // probabilità di superare una linea: binomiale negativa, dispersione per voce e per fascia di minuti (stimata sui test)
  var DISPT = { pts: [1.5, 2.5, 5, 7], reb: [2, 6, 11, 20], ast: [1.8, 5, 9, 25], tpm: [1.8, 4, 7, 16], pra: [1.5, 4, 9, 14], stl: [1.5, 2, 3, 4], blk: [1, 1.5, 2, 3], tov: [1.5, 3, 5, 8] };
  var DISP = { pts: 5, reb: 9, ast: 9, tpm: 6, stl: 3, blk: 2.5, tov: 5, pra: 9 };
  function lgam(x) { var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5], y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp); var ser = 1.000000000190015; for (var j = 0; j < 6; j++) ser += c[j] / ++y; return -tmp + Math.log(2.5066282746310005 * ser / x); }
  function pOverNB(line, mean, r) {
    if (!(mean > 0)) return 0; var k = Math.floor(line), p = r / (r + mean), cdf = 0;
    for (var i = 0; i <= k; i++) cdf += Math.exp(lgam(i + r) - lgam(r) - lgam(i + 1) + r * Math.log(p) + i * Math.log(1 - p));
    return Math.max(0, Math.min(1, 1 - cdf));
  }
  function pOverP(stat, line, mean, min) { var t = DISPT[stat]; return pOverNB(line, mean, t && min != null ? t[binOf(min)] : DISP[stat] || 6); }
  var API = { PAR: PAR, DISP: DISP, DISPT: DISPT, BIAS: BIAS, binOf: binOf, fit: fit, predict: predict, pMargin: pMargin, pTotal: pTotal, pTeam: pTeam, phi: phi, playerIndex: playerIndex, oppFactors: oppFactors, playerProj: playerProj, pOverP: pOverP, pOverNB: pOverNB, restMap: restMap, ST: ST };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.BK = API;
})(typeof window !== 'undefined' ? window : this);
