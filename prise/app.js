'use strict';
/* Page de la prise solaire : aucun framework, aucune ressource externe. */

var $ = function (id) { return document.getElementById(id); };

// Construit un élément DOM ; le texte est toujours inséré en textContent (jamais en HTML).
function h(tag, attrs) {
  var e = document.createElement(tag);
  for (var k in (attrs || {})) {
    if (k === 'class') e.className = attrs[k]; else if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]);
  }
  for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.appendChild(arguments[i]);
  return e;
}

function api(path, body) {
  var opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  return fetch(path, opt).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; });
  });
}

function fmtW(w) { return (w == null ? '—' : Math.round(w).toLocaleString('fr-BE') + ' W'); }
function fmtDuree(s) {
  s = Math.max(0, Math.round(s));
  var hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60);
  return hh ? hh + ' h ' + (mm < 10 ? '0' : '') + mm + ' min' : mm + ' min ' + (s % 60) + ' s';
}

/* ---------- Onglets ---------- */
var ONGLETS = ['tableau', 'graphique', 'reglages', 'journal'];
var courant = null, minuteur = null;

function afficher() {
  var t = location.hash.replace('#', '');
  if (ONGLETS.indexOf(t) < 0) t = 'tableau';
  if (t === courant) return;
  courant = t;
  ONGLETS.forEach(function (n) { $(n).hidden = n !== t; });
  document.querySelectorAll('#onglets a').forEach(function (a) { a.classList.toggle('actif', a.dataset.tab === t); });
  clearInterval(minuteur); minuteur = null;
  if (t === 'graphique') { chargerGraphique(); minuteur = setInterval(chargerGraphique, 60000); }
  if (t === 'reglages') chargerReglages();
  if (t === 'journal') { chargerJournal(); minuteur = setInterval(chargerJournal, 5000); }
}
window.addEventListener('hashchange', afficher);

/* ---------- Tableau de bord ---------- */
var etat = null;

function carte(titre, valeur, detail, cls, large) {
  return h('div', { class: 'carte' + (large ? ' large' : '') },
    h('div', { class: 'titre', text: titre }),
    h('div', { class: 'valeur ' + (cls || ''), text: valeur }),
    h('div', { class: 'detail', text: detail || '' }));
}

function rendreStatus(s) {
  etat = s;
  $('titre').textContent = s.nom;
  $('sous-titre').textContent = s.host + ' · ' + s.ip + ' · Wi-Fi ' + s.rssi + ' dBm';
  document.title = s.nom;

  // Bandeaux : mot de passe, simulation, alertes
  var b = $('bandeaux'); b.textContent = '';
  if (s.defaultPwd) b.appendChild(h('div', { class: 'bandeau rouge', text: 'Changez le mot de passe (« prise » par défaut) : onglet Réglages, section Mot de passe.' }));
  if (s.sim.on) b.appendChild(h('div', { class: 'bandeau jaune', text: 'SIMULATION ACTIVE : le réseau est simulé à ' + fmtW(s.sim.w) + ' (arrêt dans ' + Math.ceil(s.sim.remainingS / 60) + ' min). Le P1 n’est pas utilisé.' }));
  s.alerts.forEach(function (a) { b.appendChild(h('div', { class: 'bandeau rouge', text: a })); });

  var imp = s.gridW > 0;
  var raison = s.reason + (s.waitS > 0 ? ' — encore ' + s.waitS + ' s' : '');
  var c = $('cartes'); c.textContent = '';
  c.appendChild(carte('Relais', s.relay ? 'ON' : 'OFF', raison, s.relay ? 'etat-on' : 'etat-off', true));
  c.appendChild(carte('Puissance réseau', fmtW(Math.abs(s.gridW)), imp ? 'import' : 'réinjection'));
  c.appendChild(carte('Surplus', fmtW(Math.max(0, s.surplusW)), 'appareil : ' + fmtW(s.power)));
  c.appendChild(carte('Température', s.temp == null ? '—' : s.temp.toFixed(1) + ' °C', s.sensorOk ? 'humidité ' + Math.round(s.hum) + ' %' : 'sonde HS'));
  c.appendChild(carte('Pointe du mois', fmtW(s.peakW), 'quart d’heure : ' + fmtW(s.quarterW)));
  c.appendChild(carte('Temps ON du jour', fmtDuree(s.onTodayS), s.p1Ok ? 'P1 : ' + (s.p1Ip || '?') : 'P1 muet'));

  document.querySelectorAll('#modes button').forEach(function (bt) { bt.classList.toggle('actif', bt.dataset.mode === s.mode); });
  var e = s.ecran;
  $('liaison-info').textContent = !e ? '' : e.trouve
    ? 'Écran trouvé : ' + e.mac + ' · canal Wi-Fi ' + e.canal + ' · dernier envoi réussi ' + (e.dernierOkS == null ? 'jamais' : 'il y a ' + e.dernierOkS + ' s')
    : 'Écran non trouvé (écoute de sa balise) · canal Wi-Fi ' + e.canal;
  if (e && e.demande) $('liaison-info').textContent += ' · dernière demande : ' + e.demande + ' à ' + e.demandeHeure;
  $('mode-info').textContent = s.mode === 'auto' ? '' : 'Retour automatique en Auto dans ' + fmtDuree(s.forceS) + '.';
  $('pied').textContent = (s.time || 'heure inconnue') + ' · en marche depuis ' + fmtDuree(s.uptime) + ' · mémoire libre ' + Math.round(s.heap / 1024) + ' ko';
  if (s.sim.on) $('sim-bloc').open = true;
}

function actualiser() {
  if (document.hidden) return;
  api('/api/status').then(rendreStatus).catch(function () {
    var b = $('bandeaux'); b.textContent = '';
    b.appendChild(h('div', { class: 'bandeau rouge', text: 'Prise injoignable… nouvelle tentative.' }));
  });
}

document.querySelectorAll('#modes button').forEach(function (bt) {
  bt.addEventListener('click', function () { api('/api/mode', { mode: bt.dataset.mode }).then(actualiser); });
});
$('sim-curseur').addEventListener('input', function () { $('sim-valeur').textContent = this.value + ' W'; });
$('sim-on').addEventListener('click', function () { api('/api/sim', { on: true, w: Number($('sim-curseur').value) }).then(actualiser); });
$('sim-off').addEventListener('click', function () { api('/api/sim', { on: false }).then(actualiser); });

/* ---------- Graphique 24 h ---------- */
var hist = null;

function chargerGraphique() { api('/api/history').then(function (j) { hist = j; dessiner(); }); }

function couleur(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

var G = {};   // géométrie du dernier tracé (pour l'infobulle)

function dessiner() {
  var cv = $('canvas');
  var n = hist && hist.p ? hist.p.length : 0;
  $('graphique-vide').hidden = n > 0;
  var dpr = window.devicePixelRatio || 1;
  var W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!n) return;

  var txt = couleur('--discret'), bord = couleur('--bord');
  var gauche = 52, droite = 40, haut = 10, bas = 40, relaisH = 12;
  var x0 = gauche, x1 = W - droite, y0 = haut, y1 = H - bas - relaisH - 6;
  var pas = (hist.step || 300) * 1000, fin = Date.now();
  var tMin = fin - 288 * pas;           // axe fixe : 24 h
  function X(i) { return x0 + (x1 - x0) * ((fin - (n - 1 - i) * pas) - tMin) / (288 * pas); }

  var pmax = 500, pmin = -500;
  hist.p.forEach(function (v) { if (v > pmax) pmax = v; if (v < pmin) pmin = v; });
  pmax = Math.ceil(pmax / 500) * 500; pmin = Math.floor(pmin / 500) * 500;
  function Y(v) { return y0 + (y1 - y0) * (pmax - v) / (pmax - pmin); }

  var temps = hist.c.filter(function (v) { return v != null; });
  var cmin = temps.length ? Math.floor(Math.min.apply(null, temps) - 1) : 15;
  var cmax = temps.length ? Math.ceil(Math.max.apply(null, temps) + 1) : 25;
  if (cmax - cmin < 4) cmax = cmin + 4;
  function YT(v) { return y0 + (y1 - y0) * (cmax - v) / (cmax - cmin); }

  g.font = '11px system-ui, sans-serif'; g.textBaseline = 'middle'; g.lineWidth = 1;
  // grille et axe de gauche (W)
  g.strokeStyle = bord; g.fillStyle = txt; g.textAlign = 'right';
  var graduation = (pmax - pmin) > 4000 ? 1000 : 500;
  for (var v = Math.ceil(pmin / graduation) * graduation; v <= pmax; v += graduation) {
    g.beginPath(); g.moveTo(x0, Y(v) + .5); g.lineTo(x1, Y(v) + .5); g.stroke();
    g.fillText(v + ' W', x0 - 6, Y(v));
  }
  // axe de droite (°C)
  g.textAlign = 'left'; g.fillStyle = couleur('--temp');
  for (var k = 0; k <= 4; k++) { var tv = cmin + (cmax - cmin) * k / 4; g.fillText(tv.toFixed(0) + '°', x1 + 6, YT(tv)); }
  // heures
  g.fillStyle = txt; g.textAlign = 'center';
  var d = new Date(fin); d.setMinutes(0, 0, 0);
  for (var t = d.getTime(); t > tMin; t -= 3600000) {
    var hh = new Date(t).getHours();
    if (hh % 4 !== 0) continue;
    var xx = x0 + (x1 - x0) * (t - tMin) / (288 * pas);
    g.fillText(hh + ' h', xx, H - bas + 12 + 2);
    g.strokeStyle = bord; g.beginPath(); g.moveTo(xx + .5, y0); g.lineTo(xx + .5, y1); g.stroke();
  }
  // zéro
  g.strokeStyle = txt; g.beginPath(); g.moveTo(x0, Y(0) + .5); g.lineTo(x1, Y(0) + .5); g.stroke();

  // puissance : aires import (haut) / réinjection (bas)
  function aire(signe, col) {
    g.fillStyle = col; g.globalAlpha = .35; g.beginPath(); g.moveTo(X(0), Y(0));
    for (var i = 0; i < n; i++) g.lineTo(X(i), Y(signe > 0 ? Math.max(0, hist.p[i]) : Math.min(0, hist.p[i])));
    g.lineTo(X(n - 1), Y(0)); g.closePath(); g.fill(); g.globalAlpha = 1;
    g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath();
    for (var j = 0; j < n; j++) { var yy = Y(signe > 0 ? Math.max(0, hist.p[j]) : Math.min(0, hist.p[j])); if (j) g.lineTo(X(j), yy); else g.moveTo(X(j), yy); }
    g.stroke();
  }
  aire(1, couleur('--import')); aire(-1, couleur('--export'));

  // température
  g.strokeStyle = couleur('--temp'); g.lineWidth = 2; g.beginPath();
  var ouvert = false;
  for (var i = 0; i < n; i++) {
    if (hist.c[i] == null) { ouvert = false; continue; }
    if (ouvert) g.lineTo(X(i), YT(hist.c[i])); else { g.moveTo(X(i), YT(hist.c[i])); ouvert = true; }
  }
  g.stroke();

  // relais (bande en bas)
  var yr = H - bas + 20;
  g.fillStyle = bord; g.fillRect(x0, yr, x1 - x0, relaisH);
  g.fillStyle = couleur('--relais');
  var lg = Math.max(1, (x1 - x0) * pas / (288 * pas));
  for (var r = 0; r < n; r++) if (hist.r[r]) g.fillRect(X(r) - lg / 2, yr, lg + .5, relaisH);

  G = { n: n, X: X, x0: x0, x1: x1, y0: y0, y1: y1, pas: pas, fin: fin };
}

function infobulle(ev) {
  var tip = $('infobulle');
  if (!hist || !G.n) { tip.hidden = true; return; }
  var rect = $('canvas').getBoundingClientRect();
  var px = ev.clientX - rect.left, best = -1, dmin = 1e9;
  for (var i = 0; i < G.n; i++) { var dd = Math.abs(G.X(i) - px); if (dd < dmin) { dmin = dd; best = i; } }
  if (best < 0 || dmin > 20) { tip.hidden = true; return; }
  var t = new Date(G.fin - (G.n - 1 - best) * G.pas);
  var hm = t.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
  tip.textContent = hm + ' · ' + fmtW(hist.p[best]) + (hist.c[best] == null ? '' : ' · ' + hist.c[best].toFixed(1) + ' °C') + ' · relais ' + (hist.r[best] ? 'ON' : 'OFF');
  tip.hidden = false;
  tip.style.left = Math.min(Math.max(4, G.X(best) - 80), rect.width - 230) + 'px';
  tip.style.top = '4px';
}
$('canvas').addEventListener('pointermove', infobulle);
$('canvas').addEventListener('pointerleave', function () { $('infobulle').hidden = true; });
window.addEventListener('resize', function () { if (courant === 'graphique') dessiner(); });

/* ---------- Réglages ---------- */
var GROUPES = [
  ['Général', ['nom', 'p1ip', 'intervalle', 'moyenne']],
  ['Relais', ['gpio', 'actifbas', 'puissance', 'utilisetemp', 'chauffmin', 'minon', 'minoff', 'maxjour']],
  ['Surplus', ['marge', 'seuilimport', 'delaiactiv', 'delaicoupure', 'etalement', 'pointe', 'plagede', 'plagea']],
  ['Température', ['tmax', 'tmin', 'hyst', 'correction', 'minplagede', 'minplagea']]
];
var champs = {};

function chargerReglages() {
  api('/api/config').then(function (j) {
    var f = $('formulaire'); f.textContent = ''; champs = {};
    var parCle = {}; (j.items || []).forEach(function (it) { parCle[it.key] = it; });
    var vus = {};
    GROUPES.forEach(function (gr) { gr[1].forEach(function (k) { vus[k] = 1; }); });
    var autres = Object.keys(parCle).filter(function (k) { return !vus[k]; });
    var liste = GROUPES.concat(autres.length ? [['Autres', autres]] : []);
    liste.forEach(function (gr) {
      var fs = h('fieldset', {}, h('legend', { text: gr[0] }));
      gr[1].forEach(function (k) { if (parCle[k]) fs.appendChild(champ(parCle[k])); });
      f.appendChild(fs);
    });
    $('reglages-msg').textContent = '';
  });
}

function champ(it) {
  var id = 'c-' + it.key, input, boite;
  var unite = it.unit ? ' (' + it.unit + ')' : '';
  if (it.type === 'bool') {
    input = h('input', { type: 'checkbox', id: id }); input.checked = !!it.value;
    boite = h('div', { class: 'champ case' }, input, h('label', { for: id, text: it.label }));
  } else {
    var type = it.type === 'int' || it.type === 'float' ? 'number' : 'text';
    input = h('input', { type: type, id: id });
    if (type === 'number') {
      input.min = it.min; input.max = it.max; input.step = it.type === 'float' ? '0.1' : '1';
      input.inputMode = it.type === 'float' ? 'decimal' : 'numeric';
    }
    if (it.type === 'time') { input.placeholder = 'HH:MM'; input.pattern = '([01]?[0-9]|2[0-4]):[0-5][0-9]'; }
    input.value = it.value;
    var lim = type === 'number' ? ' — de ' + it.min + ' à ' + it.max : '';
    boite = h('div', { class: 'champ' }, h('label', { for: id, text: it.label + unite + lim }), input,
              h('div', { class: 'erreur-champ', id: 'e-' + it.key }));
  }
  champs[it.key] = { it: it, input: input };
  return boite;
}

$('enregistrer').addEventListener('click', function () {
  var corps = {}, msg = $('reglages-msg');
  document.querySelectorAll('.erreur-champ').forEach(function (e) { e.textContent = ''; });
  document.querySelectorAll('input.invalide').forEach(function (e) { e.classList.remove('invalide'); });
  for (var k in champs) {
    var c = champs[k];
    corps[k] = c.it.type === 'bool' ? c.input.checked : c.input.value;
  }
  msg.className = 'msg'; msg.textContent = 'Enregistrement…';
  api('/api/config', corps).then(function (r) {
    if (r.ok) {
      var texte = 'Réglages enregistrés.';
      if (r.restart) texte += ' Le GPIO / la polarité du relais ne changeront qu’au redémarrage.';
      if (r.hostChanged) texte += ' Nouvelle adresse : http://' + r.host + ' (rechargez la page à cette adresse).';
      msg.className = 'msg ok'; msg.textContent = texte;
      actualiser();
    } else {
      msg.className = 'msg err'; msg.textContent = r.error || 'Échec de l’enregistrement.';
      (r.errors || []).forEach(function (e) {
        var z = $('e-' + e.key); if (z) z.textContent = e.error;
        if (champs[e.key]) champs[e.key].input.classList.add('invalide');
      });
    }
  }).catch(function () { msg.className = 'msg err'; msg.textContent = 'Prise injoignable.'; });
});

$('pwd-ok').addEventListener('click', function () {
  var m = $('pwd-msg'), a = $('pwd1').value, b = $('pwd2').value;
  if (a !== b) { m.className = 'msg err'; m.textContent = 'Les deux mots de passe sont différents.'; return; }
  api('/api/password', { password: a }).then(function (r) {
    if (r.ok) {
      m.className = 'msg ok'; m.textContent = 'Mot de passe modifié. Le navigateur va le redemander.';
      $('pwd1').value = ''; $('pwd2').value = '';
    } else { m.className = 'msg err'; m.textContent = r.error || 'Échec.'; }
  });
});

/* ---------- Journal ---------- */
function chargerJournal() {
  api('/api/log').then(function (j) {
    var ul = $('liste-journal'); ul.textContent = '';
    if (!Array.isArray(j) || !j.length) { ul.appendChild(h('li', { text: 'Aucun événement.' })); return; }
    j.forEach(function (e) { ul.appendChild(h('li', {}, h('time', { text: e.t }), h('span', { text: e.m }))); });
  });
}

/* ---------- Démarrage ---------- */
afficher();
actualiser();
setInterval(actualiser, 2000);
document.addEventListener('visibilitychange', actualiser);
