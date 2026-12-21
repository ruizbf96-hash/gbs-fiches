// ==UserScript==
// @name         Fiche critère GBS (code bloquant SAGA)
// @namespace    gea-garantie
// @version      1.1
// @description  Boîte à outils GBS : fiche critère à partir du code bloquant SAGA (ex. 995A_93W5) et circulaires par n° ou par mot (ex. 391-2021, accord préalable). Page « Fiche critère » (raccourci ou bouton depuis SAGA), bouton bleu dans ElsaPro et sur GBS.
// @match        https://grp.volkswagenag.com/elsapro/*
// @match        https://www.gbs-garantie.fr/*
// @match        http://www.gbs-garantie.fr/*
// @match        https://www.outils-gbs.fr/*
// @match        https://grp.global.volkswagenag.com/gui/*
// @match        https://ruizbf96-hash.github.io/gbs-fiches/*
// @updateURL    https://ruizbf96-hash.github.io/gbs-fiches/fiche-critere.user.js
// @downloadURL  https://ruizbf96-hash.github.io/gbs-fiches/fiche-critere.user.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      ruizbf96-hash.github.io
// @connect      www.gbs-garantie.fr
// @run-at       document-idle
// @noframes
// ==/UserScript==

// Script indépendant du bouton DGI (aucune donnée ni élément de page en commun).
// Code bloquant SAGA (ex. 995A_93W5 = ID-Critère + identification de la version)
// -> fiche critère de la Boîte à outils GBS (www.gbs-garantie.fr/outils/NNN), affichée sur place.

(function () {
  'use strict';

  const GBS_RACINE = 'https://www.gbs-garantie.fr';
  const OUTILS_URL = GBS_RACINE + '/outils';
  const GRP_URL = 'https://grp.global.volkswagenag.com/gui/eu-west-1/';
  // page « Portail GBS » du portail GRP (bouton « Open »)
  const GRP_GBS_URL = 'https://grp.global.volkswagenag.com/gui/eu-west-1/application/838';
  const SCRIPT_URL = 'https://ruizbf96-hash.github.io/gbs-fiches/fiche-critere.user.js';
  // Avec des @grant, le script tourne dans un bac à sable : le jQuery de la page n'est visible que via unsafeWindow
  const PAGE = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const VERSION = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '?';
  const BLEU = '#1b4a8a';
  const SUR_GBS = location.host.includes('gbs-garantie.fr');
  const diag = {}; // ce que le script a vu, pour « Copier le diagnostic »

  // ---------- Outils ----------
  const escH = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const propre = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const sansAccents = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // clé de comparaison : 995A_93W5 = 995A 93W5 = 995a-93w5
  const cle = s => sansAccents(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const versDoc = html => new DOMParser().parseFromString(String(html || ''), 'text/html');
  const dateFr = s => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? +new Date(+m[3], m[2] - 1, +m[1]) : 0; };

  function requete(url, opt) {
    return new Promise((ok, ko) => GM_xmlhttpRequest(Object.assign({
      method: 'GET', url, timeout: 20000, anonymous: false,
      onload: r => ok(r), onerror: () => ko('reseau'), ontimeout: () => ko('reseau')
    }, opt || {})));
  }
  // Pas connecté à GBS : page 403 « Vous êtes déconnecté »
  const estDeconnecte = r => r.status === 403 || /\/403(\/|\?|$)/.test(r.finalUrl || '')
    || /vous [êe]tes d[ée]connect[ée]/i.test(r.responseText || '');

  // Parcourt la page et tous ses cadres (même domaine)
  function tousLesDocs(win, out = []) {
    try { out.push(win.document); } catch (e) { return out; }
    for (let i = 0; i < win.frames.length; i++) tousLesDocs(win.frames[i], out);
    return out;
  }

  // ---------- Lecture du code ----------
  // Accepte le code (995A_93W5) ou une ligne copiée (Ctrl+C) dans l'onglet « Critères » de SAGA :
  // « [case] ID-Critère <tab> Identification de la version <tab> Désignation <tab> Date ».
  // strict : seulement un code sûr (lecture automatique du presse-papiers)
  function extraireCode(texte, strict) {
    const t = String(texte || '').toUpperCase();
    const m = t.match(/(?<![A-Z0-9])(?=[A-Z]*\d)[A-Z0-9]{3,8}_[A-Z0-9]{2,8}(?![A-Z0-9])/);
    if (m) return m[0];
    for (const ligne of t.split(/\r?\n/)) {
      const c = ligne.split('\t').map(s => s.trim());
      for (let i = 0; i + 1 < c.length; i++) {
        if (/^(?=[A-Z]*\d)[A-Z0-9]{3,8}$/.test(c[i]) && /^[A-Z0-9]{2,8}$/.test(c[i + 1])) return c[i] + '_' + c[i + 1];
      }
    }
    if (strict) return '';
    const s = propre(t);
    return /^[A-Z0-9][A-Z0-9 _\-]{1,24}$/.test(s) && /\d/.test(s) ? s : '';
  }
  // Code visible dans la page (ou texte sélectionné), pour pré-remplir la saisie
  function codeDansPage(selection) {
    const sel = propre(selection);
    if (sel.length >= 2 && sel.length <= 60) return extraireCode(sel, true) || sel;
    for (const d of tousLesDocs(window)) {
      try { const c = extraireCode(d.body ? d.body.innerText : '', true); if (c) return c; } catch (e) { /* cadre illisible */ }
    }
    return '';
  }
  // Ce que l'on cherche : un code critère SAGA (995A_93W5, ou ligne copiée dans SAGA),
  // sinon un n° de circulaire ou des mots (391-2021, accord préalable)
  const lireSaisie = texte => extraireCode(texte, true) || propre(texte).slice(0, 80);
  const estCodeFC = s => !!extraireCode(s, true);
  const RUBRIQUES = {
    fc: { nom: 'Fiches critères', badge: 'Fiche critère', re: /^\s*fiches?\s+crit[eè]res?\s*\(\s*(\d+)\s*\)/i },
    circ: { nom: 'Circulaires', badge: 'Circulaire', re: /^\s*circulaires?\s*\(\s*(\d+)\s*\)/i }
  };
  // rubriques à lire : un code critère -> Fiches critères ; un n° ou des mots -> Circulaires et Fiches critères
  const rubriquesPour = s => estCodeFC(s) ? ['fc'] : ['circ', 'fc'];
  const badge = f => f.rubrique && RUBRIQUES[f.rubrique] ? RUBRIQUES[f.rubrique].badge
    : /^\s*circulaire/i.test(f.nom) ? 'Circulaire' : estCodeFC(f.nom) ? 'Fiche critère' : '';
  const titreRecherche = s => estCodeFC(s) ? `Fiche critère – ${s}` : `Boîte à outils GBS – « ${s} »`;

  // ---------- Liste des fiches de la Boîte à outils ----------
  // Une fiche = lien (ou ligne cliquable) vers /outils/NNN
  const RE_FICHE = /((?:https?:\/\/[^\s'"<>]*?)?\/outils\/(\d+))(?!\d)/;
  function fichesDuDoc(racine, base) {
    const parId = new Map();
    racine.querySelectorAll('a[href], [data-href], [data-url], [data-link], [onclick]').forEach(el => {
      for (const at of ['href', 'data-href', 'data-url', 'data-link', 'onclick']) {
        const m = (el.getAttribute(at) || '').match(RE_FICHE);
        if (!m) continue;
        const id = m[2];
        if (parId.has(id)) break;
        let url;
        try { url = new URL(m[1], base).href.replace(/^http:/, 'https:'); } catch (e) { break; }
        if (!/(^|\.)gbs-garantie\.fr$/i.test(new URL(url).hostname)) break;
        const ligne = el.closest('tr');
        const cellules = ligne ? [...ligne.children].map(td => propre(td.textContent)).filter(Boolean) : [];
        const nom = (ligne && cellules[0]) || propre(el.textContent) || `Fiche ${id}`;
        const texte = cellules.join(' | ') || nom;
        parId.set(id, { id, url, nom: nom.slice(0, 200), texte: texte.slice(0, 400),
          publie: (texte.match(/\b\d{2}\/\d{2}\/\d{4}\b/) || [''])[0] });
        break;
      }
    });
    return [...parId.values()];
  }
  function fusionner(a, b) {
    const m = new Map(a.map(f => [f.id, f]));
    for (const f of b || []) if (!m.has(f.id)) m.set(f.id, f);
    return [...m.values()];
  }
  // Sur GBS : la page affichée, y compris les lignes des tableaux paginés (DataTables) qui ne sont pas à l'écran
  function fichesDuDOMVivant() {
    let fiches = fichesDuDoc(document, location.href);
    const $ = PAGE.jQuery;
    if (!($ && $.fn && $.fn.dataTable && $.fn.dataTable.tables)) return fiches;
    const inerte = document.implementation.createHTMLDocument(''); // rien ne s'y charge ni ne s'y exécute
    for (const t of $.fn.dataTable.tables()) {
      try {
        const dt = $(t).DataTable();
        const noeuds = dt.rows().nodes().toArray();
        const donnees = JSON.parse(JSON.stringify(dt.rows().data().toArray()));
        const tbl = inerte.createElement('table');
        const tb = inerte.createElement('tbody');
        tbl.appendChild(tb);
        donnees.forEach((d, i) => {
          if (noeuds[i]) { tb.appendChild(inerte.importNode(noeuds[i], true)); return; }
          const tr = inerte.createElement('tr');
          (Array.isArray(d) ? d : Object.values(d || {})).forEach(v => {
            const td = inerte.createElement('td');
            td.innerHTML = String(v == null ? '' : v);
            tr.appendChild(td);
          });
          tb.appendChild(tr);
        });
        fiches = fusionner(fiches, fichesDuDoc(tbl, location.href));
      } catch (e) { diag.erreurTableau = String(e); }
    }
    return fiches;
  }
  // Menu de la Boîte à outils : « Fiches critères (77) », « CIRCULAIRES (70) »…
  function comptesMenu(racine) {
    const re = /^([^()]{2,60}?)\s*\(\s*(\d{1,4})\s*\)\s*[→›>]?$/;
    const vus = new Map();
    racine.querySelectorAll('a, li, button, [role="tab"], [role="button"], div, span').forEach(el => {
      const m = propre(el.textContent).match(re);
      if (!m || [...el.children].some(c => re.test(propre(c.textContent)))) return;
      if (!vus.has(m[1])) vus.set(m[1], +m[2]);
    });
    return vus;
  }
  // Adresses des rubriques « Fiches critères » et « Circulaires », si le menu en donne
  function liensCategorie(doc, base) {
    const urls = new Set();
    doc.querySelectorAll('a, button, li, div, span').forEach(el => {
      const t = propre(el.textContent);
      if (el.children.length > 3 || t.length > 60 || !Object.values(RUBRIQUES).some(r => r.re.test(t))) return;
      for (let n = el, k = 0; n && k < 3; n = n.parentElement, k++) {
        for (const at of n.getAttributeNames()) {
          const v = n.getAttribute(at) || '';
          const m = v.match(/^\s*((?:https?:\/\/[^\s'"]*gbs-garantie\.fr)?\/[^\s'"<>]*)\s*$/i)
            || v.match(/['"]((?:https?:\/\/[^'"\s]*gbs-garantie\.fr)?\/[^'"\s<>]+)['"]/i);
          if (!m || m[1].length < 2 || /\.(png|jpe?g|gif|svg|css|js)(\?|$)/i.test(m[1]) || /^\/\//.test(m[1])) continue;
          try { urls.add(new URL(m[1], base).href); } catch (e) { /* ignoré */ }
        }
      }
    });
    return [...urls].filter(u => u.split('#')[0] !== base.split('#')[0]).slice(0, 6);
  }

  // Lecture de /outils (gardée 30 min) ; la liste mémorisée sur GBS est relue à chaque recherche,
  // car un autre onglet (GBS) a pu la compléter entre-temps
  let lecture = null;
  async function lireOutils() {
    if (lecture && Date.now() - lecture.ts < 30 * 60 * 1000) return lecture;
    const r = await requete(OUTILS_URL);
    if (estDeconnecte(r)) throw 'deconnecte';
    const base = r.finalUrl || OUTILS_URL;
    const doc = versDoc(r.responseText);
    let fiches = fichesDuDoc(doc, base);
    const cats = liensCategorie(doc, base);
    for (const u of cats) {
      try {
        const r2 = await requete(u);
        if (!estDeconnecte(r2) && r2.status < 400) fiches = fusionner(fiches, fichesDuDoc(versDoc(r2.responseText), r2.finalUrl || u));
      } catch (e) { /* ignoré */ }
    }
    const comptes = comptesMenu(doc);
    const premiereLigne = doc.querySelector('tbody tr');
    lecture = { ts: Date.now(), fiches, attendu: [...comptes.values()].reduce((a, b) => a + b, 0),
      diag: { statut: r.status, url: base, categories: cats, menu: [...comptes].slice(0, 20).map(([k, v]) => `${k} (${v})`),
        ligne: premiereLigne ? premiereLigne.outerHTML.slice(0, 500) : '' } };
    return lecture;
  }
  async function chargerListe(saisie) {
    const l = await lireOutils();
    let fiches = fusionner(SUR_GBS ? fichesDuDOMVivant() : [], l.fiches);
    const lues = fiches.length;
    // liste mémorisée lors des passages sur la Boîte à outils GBS
    const copie = GM_getValue('fcListe', null);
    const memo = copie && copie.fiches && Date.now() - copie.ts < 30 * 24 * 3600 * 1000 ? copie.fiches : [];
    fiches = fusionner(fiches, memo);
    // la page /outils ne contient pas toutes les fiches (rubriques chargées au clic) : les rubriques
    // utiles doivent alors avoir été lues sur GBS depuis moins de 24 h (nouvelles circulaires)
    const rubLues = GM_getValue('fcRubriques', {});
    const recentes = rubriquesPour(saisie).every(k => Date.now() - (rubLues[k] || 0) < 24 * 3600 * 1000);
    const complet = fiches.length > 0 && (!l.attendu || lues >= 0.8 * l.attendu || recentes);
    diag.liste = Object.assign({ lues, memorisees: memo.length, total: fiches.length, attendu: l.attendu, rubriques: rubLues, complet,
      exemples: fiches.slice(0, 10).map(f => `${f.nom} → ${f.url.replace(GBS_RACINE, '')}`) }, l.diag);
    if (fiches.length > memo.length) GM_setValue('fcListe', { ts: Date.now(), fiches });
    return { fiches, complet };
  }
  function memoriser(fiches) {
    const copie = GM_getValue('fcListe', null);
    GM_setValue('fcListe', { ts: Date.now(), fiches: fusionner(fiches, copie && copie.fiches) });
  }

  // Recherche du site GBS (formulaire de l'accueil), en secours
  async function rechercheSite(code) {
    const r = await requete(GBS_RACINE + '/home');
    if (estDeconnecte(r)) throw 'deconnecte';
    const base = r.finalUrl || GBS_RACINE + '/home';
    const doc = versDoc(r.responseText);
    const texteChamps = 'input[type="search"], input[type="text"], input:not([type])';
    const form = [...doc.querySelectorAll('form')].find(f => !f.querySelector('input[type="password"]') && f.querySelector(texteChamps));
    if (!form) { diag.rechercheSite = 'pas de formulaire de recherche sur /home'; return []; }
    const champs = [...form.querySelectorAll(texteChamps)];
    const champ = form.querySelector('input[type="search"]')
      || champs.find(i => /search|recherch|^q$|query|mot|keyword|terme/i.test(`${i.name} ${i.id} ${i.getAttribute('placeholder') || ''}`))
      || champs[0];
    if (!champ || !champ.name) { diag.rechercheSite = 'champ de recherche sans nom'; return []; }
    const p = new URLSearchParams();
    form.querySelectorAll('input[name], select[name]').forEach(i => {
      if (i === champ) return;
      const type = (i.getAttribute('type') || '').toLowerCase();
      if (['submit', 'button', 'image', 'file', 'password', 'reset'].includes(type)) return;
      if (['checkbox', 'radio'].includes(type) && !i.hasAttribute('checked')) return;
      p.append(i.name, i.value || '');
    });
    p.set(champ.name, code);
    const action = new URL(form.getAttribute('action') || base, base).href;
    const post = /^post$/i.test(form.getAttribute('method') || '');
    const r2 = post
      ? await requete(action, { method: 'POST', data: p.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      : await requete(action + (action.includes('?') ? '&' : '?') + p.toString());
    if (estDeconnecte(r2)) throw 'deconnecte';
    const res = fichesDuDoc(versDoc(r2.responseText), r2.finalUrl || action);
    diag.rechercheSite = { action, methode: post ? 'POST' : 'GET', champ: champ.name, statut: r2.status, resultats: res.length };
    return res;
  }

  // Garde les documents dont le nom contient le code, le n° ou tous les mots cherchés ; les plus exacts d'abord
  function filtrer(fiches, saisie) {
    const c = cle(saisie);
    const mots = motsDe(saisie);
    if (c.length < 2 || !mots.length) return [];
    const res = [];
    for (const f of fiches) {
      const toks = sansAccents(f.nom).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
      const tn = motsDe(f.nom), tt = motsDe(f.texte);
      let score = 0;
      if (cle(f.nom) === c) score = 4;
      else if (fenetre(toks, c)) score = 3;
      else if (mots.every(w => motTrouve(w, tn))) score = 2;
      else if (mots.every(w => motTrouve(w, tt))) score = 1;
      if (score) res.push(Object.assign({}, f, { score }));
    }
    return res.sort((a, b) => b.score - a.score || dateFr(b.publie) - dateFr(a.publie) || a.nom.localeCompare(b.nom));
  }
  const MOTS_VIDES = new Set(['de', 'du', 'la', 'le', 'les', 'des', 'et', 'en', 'au', 'aux', 'un', 'une', 'sur', 'pour', 'par', 'avec', 'dans']);
  const motsDe = s => sansAccents(s).toLowerCase().split(/[^a-z0-9]+/)
    .filter(w => w && (/\d/.test(w) || (w.length > 1 && !MOTS_VIDES.has(w))));
  // un nombre doit être un mot entier (391 ≠ 1391) ; un mot peut être un début de mot (« prealab » → « préalable »)
  const motTrouve = (w, toks) => toks.some(t => t === w || (!/^\d+$/.test(w) && w.length >= 3 && t.startsWith(w)));
  // le code forme un ou plusieurs mots entiers du nom (« Fiche critère 995A_93W5 »)
  function fenetre(toks, c) {
    for (let i = 0; i < toks.length; i++) {
      let s = '';
      for (let j = i; j < toks.length && s.length < c.length; j++) { s += toks[j]; if (s === c) return true; }
    }
    return false;
  }
  // Une seule fiche (ou une seule nettement plus exacte) : on l'ouvre directement
  function choisir(res) {
    if (res.length === 1) return res[0];
    if (!res.length || res[0].score < 3) return null;
    return res.filter(r => r.score === res[0].score).length === 1 ? res[0] : null;
  }

  // ---------- Contenu d'une fiche ----------
  const MARQUES = [/type\s+de\s+crit/i, /\bobjet\s*:/i, /message\s+dans\s+saga/i, /publi[ée]e?\s+le/i, /d[ée]blocage/i];
  // Le cadre blanc de la fiche : le plus petit bloc qui contient au moins 2 rubriques,
  // élargi tant qu'on n'atteint pas l'en-tête, le titre ou le bandeau « Retour boîte à outils »
  function contenuFiche(doc) {
    let carte = null, lg = Infinity;
    for (const el of doc.body.querySelectorAll('*')) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      const t = el.textContent || '';
      if (t.length >= lg) continue;
      if (MARQUES.filter(re => re.test(t)).length >= 2) { carte = el; lg = t.length; }
    }
    if (!carte) {
      // autre document (circulaire…) : le bloc qui porte « Publié le 22/11/2021 »
      lg = Infinity;
      for (const el of doc.body.querySelectorAll('*')) {
        const t = el.textContent || '';
        if (t.length < lg && /publi[ée]e?\s+le\s*:?\s*\d/i.test(t)) { carte = el; lg = t.length; }
      }
    }
    if (!carte) {
      const el = doc.querySelector('main, article, [role="main"], #content, .content') || doc.body;
      return { el, source: 'secours ' + el.tagName };
    }
    const arret = p => !p || p === doc.body || p === doc.documentElement
      || /retour\s+(à\s+la\s+)?bo[iî]te/i.test(p.textContent || '') || p.querySelector('header, nav, footer, h1');
    let n = carte;
    while (!arret(n.parentElement)) n = n.parentElement;
    return { el: n, source: 'carte ' + n.tagName };
  }
  function titreFiche(doc) {
    const t = [...doc.querySelectorAll('h1, h2, h3, [class*="title"], [class*="titre"]')]
      .map(e => propre(e.textContent)).find(x => /fiche\s+crit/i.test(x) && x.length < 120);
    return t || propre((doc.querySelector('h1') || {}).textContent || doc.title || '');
  }
  function nettoyer(racine, base) {
    // document intégré (PDF de la circulaire…) : remplacé par un lien
    racine.querySelectorAll('iframe[src], embed[src], object[data]').forEach(e => {
      const a = e.ownerDocument.createElement('a');
      a.setAttribute('href', e.getAttribute('src') || e.getAttribute('data'));
      a.textContent = '📄 Ouvrir le document';
      e.replaceWith(a);
    });
    racine.querySelectorAll('script, style, noscript, iframe, object, embed, link, meta, template, nav, input, button, select, textarea')
      .forEach(e => e.remove());
    for (const el of [racine, ...racine.querySelectorAll('*')]) {
      for (const at of [...el.attributes]) {
        const n = at.name.toLowerCase();
        if (n.startsWith('on') || n === 'id' || n === 'class' || n === 'srcset') el.removeAttribute(at.name);
      }
      const h = el.getAttribute('href');
      if (h != null) {
        if (/^\s*(javascript|data|vbscript):/i.test(h)) el.removeAttribute('href');
        else {
          try { el.setAttribute('href', new URL(h, base).href); } catch (e) { /* tel quel */ }
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener');
        }
      }
      // images : chargées ensuite (avec la session GBS si on n'est pas sur GBS)
      if (el.tagName === 'IMG' && el.getAttribute('src')) {
        try { el.setAttribute('data-fc-src', new URL(el.getAttribute('src'), base).href); } catch (e) { /* ignorée */ }
        el.removeAttribute('src');
      }
    }
  }
  async function chargerFiche(url) {
    const r = await requete(url);
    if (estDeconnecte(r)) throw 'deconnecte';
    if (r.status >= 400) throw 'introuvable';
    const doc = versDoc(r.responseText);
    const base = r.finalUrl || url;
    const titre = titreFiche(doc);
    const { el, source } = contenuFiche(doc);
    const copie = el.cloneNode(true);
    nettoyer(copie, base);
    diag.fiche = { url, statut: r.status, titre, source, extrait: propre(copie.textContent).slice(0, 300) };
    return { titre, html: copie.innerHTML, texte: titre + ' ' + propre(doc.body ? doc.body.textContent : '') };
  }
  // « Code de déblocage : 7Q4K » (deux-points ou cellule de tableau) ; le code contient au moins un chiffre
  function codeDeblocage(texte) {
    const m = String(texte || '').match(/code\s+(?:de\s+)?d[ée]blocage[^:\t\n]{0,40}?[ \t]*[:\t]\s*((?=[A-Z0-9_\-\/.]*\d)[A-Z0-9][A-Z0-9_\-\/.]{1,30})/i);
    return m ? m[1].replace(/[.\-\/]+$/, '') : '';
  }
  function surligner(racine, mot) {
    const w = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
    const noeuds = [];
    while (w.nextNode()) if (w.currentNode.nodeValue.includes(mot)) noeuds.push(w.currentNode);
    noeuds.forEach(n => {
      const frag = document.createDocumentFragment();
      n.nodeValue.split(mot).forEach((p, i) => {
        if (i) { const m = document.createElement('mark'); m.textContent = mot; frag.appendChild(m); }
        frag.appendChild(document.createTextNode(p));
      });
      n.parentNode.replaceChild(frag, n);
    });
  }
  function imageEnDataUrl(url) {
    return new Promise(ok => GM_xmlhttpRequest({
      method: 'GET', url, responseType: 'blob', timeout: 20000, anonymous: false,
      onload: r => {
        if (r.status >= 400 || !r.response) return ok('');
        const fr = new FileReader();
        fr.onload = () => ok(fr.result);
        fr.onerror = () => ok('');
        fr.readAsDataURL(r.response);
      },
      onerror: () => ok(''), ontimeout: () => ok('')
    }));
  }

  // ---------- Affichage ----------
  // Sur la page « Fiche critère » (#fc-zone) le résultat s'affiche dans la page ; ailleurs dans un panneau
  const zonePage = () => document.getElementById('fc-zone');
  function cadre(code) {
    const zone = zonePage();
    document.getElementById('fc-panel')?.remove();
    const d = document.createElement('div');
    d.id = 'fc-panel';
    const commun = { background: '#fff', border: `3px solid ${BLEU}`, borderRadius: '10px', padding: '14px', color: '#222', textAlign: 'left' };
    Object.assign(d.style, commun, zone ? { font: '14px Arial' } : {
      position: 'fixed', top: '20px', right: '20px', width: '640px', maxWidth: 'calc(100vw - 40px)', maxHeight: '85vh',
      overflow: 'auto', zIndex: 2147483646, boxShadow: '0 6px 24px rgba(0,0,0,.35)', font: '13px Arial'
    });
    d.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <b style="font-size:15px;color:${BLEU}">${escH(titreRecherche(code))}</b>
        ${zone ? '' : '<span data-fc="fermer" title="Fermer" style="cursor:pointer;font-size:18px">✕</span>'}
      </div>
      <div data-fc="corps" style="margin-top:8px"></div>
      ${zone ? '' : `<div style="border-top:2px solid ${BLEU};margin-top:12px;padding-top:10px">
        <div style="font-weight:bold;margin-bottom:6px">Autre recherche : code SAGA, n° de circulaire ou mots</div>
        <div style="display:flex;gap:6px">
          <input data-fc="nouveau" placeholder="ex. 995A_93W5, 391-2021, accord préalable" style="flex:1;padding:7px;font-size:14px;border:1px solid #aaa;border-radius:5px">
          <button data-fc="go" style="padding:7px 14px;background:${BLEU};color:#fff;border:none;border-radius:5px;font-weight:bold;cursor:pointer">Chercher</button>
        </div></div>`}
      <div style="margin-top:8px;text-align:right"><a href="#" data-fc="diag" style="color:#999;font-size:11px">Copier le diagnostic</a></div>`;
    (zone || document.body).appendChild(d);
    const fermer = d.querySelector('[data-fc="fermer"]');
    if (fermer) fermer.onclick = () => d.remove();
    const champ = d.querySelector('[data-fc="nouveau"]');
    if (champ) {
      const relancer = () => { const c = lireSaisie(champ.value); if (c) chercher(c); };
      d.querySelector('[data-fc="go"]').onclick = relancer;
      champ.addEventListener('keydown', e => { if (e.key === 'Enter') relancer(); });
    }
    const dg = d.querySelector('[data-fc="diag"]');
    dg.onclick = e => {
      e.preventDefault();
      navigator.clipboard.writeText(diagnostic()).then(() => { dg.textContent = 'Diagnostic copié ✓'; });
    };
    return d.querySelector('[data-fc="corps"]');
  }
  function statut(code, html) {
    const c = cadre(code);
    c.innerHTML = html;
    return c;
  }
  function diagnostic() {
    return `Fiche critère v${VERSION} – ${location.href}\n${JSON.stringify(diag, null, 1)}`.slice(0, 8000);
  }

  function afficherFiche(code, f, res, fiche) {
    const corps = cadre(code);
    const entete = document.createElement('div');
    entete.innerHTML = `
      <div style="font-size:16px;font-weight:bold;color:#0a2f5c">${escH(fiche.titre || f.nom)}</div>
      ${fiche.titre && cle(fiche.titre) !== cle(f.nom) ? `<div style="color:#333">${escH(f.nom)}</div>` : ''}
      <div style="margin:4px 0 8px"><a href="${escH(f.url)}" target="_blank" rel="noopener" style="color:#0a4b9c;font-weight:bold">Ouvrir ${{ 'Circulaire': 'la circulaire', 'Fiche critère': 'la fiche' }[badge(f)] || 'le document'} sur GBS ↗</a></div>`;
    corps.appendChild(entete);
    if (estCodeFC(code) && !cle(fiche.texte).includes(cle(code))) {
      const att = document.createElement('div');
      Object.assign(att.style, { background: '#fff3e0', border: '1px solid #f39200', borderRadius: '6px', padding: '8px 10px', marginBottom: '8px' });
      att.innerHTML = `⚠ Cette fiche ne mentionne pas le code <b>${escH(code)}</b> : vérifiez qu'il s'agit de la bonne fiche.`;
      corps.appendChild(att);
    }
    const boite = document.createElement('div');
    corps.appendChild(boite);
    const hote = document.createElement('div');
    Object.assign(hote.style, { border: '1px solid #d8dce6', borderRadius: '8px', padding: '12px 14px', background: '#fff' });
    corps.appendChild(hote);
    // la fiche est isolée du style de la page (ElsaPro, GBS…)
    const ombre = hote.attachShadow({ mode: 'open' });
    ombre.innerHTML = `<style>
        :host { all: initial; display: block; }
        .fc { font: 14px/1.45 Arial, sans-serif; color: #1d2f4f; }
        p { margin: 6px 0; } img { max-width: 100%; height: auto; }
        table { border-collapse: collapse; max-width: 100%; } td, th { border: 1px solid #ccd; padding: 4px 6px; vertical-align: top; }
        a { color: #0a4b9c; } u { color: ${BLEU}; } mark { background: #ffe066; padding: 0 2px; }
        hr { border: 0; border-top: 1px solid #ccd; }
      </style><div class="fc">${fiche.html}</div>`;
    const contenu = ombre.querySelector('.fc');
    contenu.querySelectorAll('img[data-fc-src]').forEach(img => {
      const src = img.getAttribute('data-fc-src');
      if (SUR_GBS || !/^https:\/\/[^/]*gbs-garantie\.fr\//i.test(src)) { img.src = src; return; }
      imageEnDataUrl(src).then(d => { img.src = d || src; });
    });
    const deb = codeDeblocage(contenu.innerText || contenu.textContent);
    if (deb) {
      surligner(contenu, deb);
      boite.innerHTML = `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;background:#eef8ee;border:2px solid #2e8b3a;border-radius:8px;padding:8px 12px;margin-bottom:10px">
          <span>Code de déblocage repéré :</span><b style="font-size:18px;letter-spacing:1px">${escH(deb)}</b>
          <button data-fc="copier" style="padding:5px 10px;cursor:pointer">Copier</button>
          <span style="color:#555;font-size:12px">Vérifiez les conditions dans la fiche ci-dessous.</span></div>`;
      const b = boite.querySelector('[data-fc="copier"]');
      b.onclick = () => navigator.clipboard.writeText(deb).then(() => { b.textContent = 'Copié ✓'; });
    }
    const autres = res.filter(x => x.id !== f.id);
    if (autres.length) {
      const div = document.createElement('div');
      div.style.marginTop = '10px';
      div.innerHTML = `<div style="font-weight:bold;margin-bottom:4px">Autres résultats (${autres.length})</div>`
        + autres.map((x, i) => `<div style="padding:2px 0"><a href="#" data-fc-j="${i}" style="color:#0a4b9c">${escH(x.nom)}</a>
          <span style="color:#777;font-size:12px">${escH(x.publie)}</span></div>`).join('');
      div.querySelectorAll('[data-fc-j]').forEach(a => a.onclick = e => {
        e.preventDefault();
        ouvrirFiche(code, autres[+a.dataset.fcJ], res).catch(err => gererErreur(code, err));
      });
      corps.appendChild(div);
    }
  }

  function afficherListe(code, res, total) {
    const corps = cadre(code);
    if (!res.length) {
      corps.innerHTML = `
        <div style="padding:10px;background:#fff3e0;border-radius:6px">${estCodeFC(code)
          ? `Aucune fiche critère trouvée pour <b>${escH(code)}</b>.`
          : `Aucune circulaire ni fiche critère trouvée pour <b>« ${escH(code)} »</b>.`}</div>
        <div style="color:#555;margin:8px 0">${total} documents lus dans la Boîte à outils GBS. ${estCodeFC(code)
          ? 'Vérifiez le code tel qu\'il apparaît dans SAGA (ID-Critère et version, ex. <b>995A_93W5</b>).'
          : 'Essayez un autre mot, un début de mot, ou le n° de la circulaire (ex. <b>391-2021</b> ou <b>391</b>).'}</div>
        <a href="${OUTILS_URL}" target="_blank" rel="noopener" style="color:#0a4b9c;font-weight:bold">Ouvrir la Boîte à outils GBS ↗</a>
        <button data-fc="relire" style="margin-left:10px;padding:5px 10px;cursor:pointer">Relire la liste sur GBS</button>`;
      corps.querySelector('[data-fc="relire"]').onclick = () => {
        GM_deleteValue('fcRubriques');
        GM_deleteValue('fcListe');
        lecture = null;
        if (!SUR_GBS) ouvrirGBS(code);
        else if (/^\/outils\/?$/.test(location.pathname)) piloterOutils(code);
        else location.href = `${OUTILS_URL}#fc=${encodeURIComponent(code)}`;
      };
      return;
    }
    const MAX = 50;
    const vus = res.slice(0, MAX);
    corps.innerHTML = `<div style="margin-bottom:6px">${res.length} résultat${res.length > 1 ? 's' : ''}${res.length > MAX ? ` (les ${MAX} premiers : précisez la recherche)` : ''} :</div>`
      + vus.map((f, i) => `
        <div style="border-top:1px solid #eee;padding:8px 0;display:flex;gap:10px;align-items:center">
          <div style="flex:1">${badge(f) ? `<span style="font-size:11px;background:#eef3fb;color:${BLEU};border-radius:4px;padding:1px 6px;margin-right:6px">${escH(badge(f))}</span>` : ''}<b style="color:#0a4b9c">${escH(f.nom)}</b>
            <div style="color:#777;font-size:12px">${escH(f.publie ? 'Publié le ' + f.publie : '')}</div></div>
          <button data-fc-i="${i}" style="padding:6px 12px;background:${BLEU};color:#fff;border:none;border-radius:5px;cursor:pointer">Afficher</button>
        </div>`).join('');
    corps.querySelectorAll('[data-fc-i]').forEach(b => b.onclick = () =>
      ouvrirFiche(code, vus[+b.dataset.fcI], res).catch(err => gererErreur(code, err)));
  }

  // ---------- Recherche ----------
  let enCours = 0;
  async function chercher(saisie) {
    saisie = propre(saisie);
    if (estCodeFC(saisie)) saisie = saisie.toUpperCase();
    if (cle(saisie).length < 2) return;
    const code = saisie;
    const n = ++enCours;
    Object.keys(diag).forEach(k => delete diag[k]);
    diag.recherche = code;
    statut(code, 'Recherche dans la Boîte à outils GBS…');
    try {
      const { fiches, complet } = await chargerListe(code);
      let res = filtrer(fiches, code);
      if (!res.length) {
        // secours : la recherche du site GBS
        const trouvees = await rechercheSite(code).catch(e => { if (e === 'deconnecte') throw e; diag.rechercheSite = 'erreur ' + e; return []; });
        res = filtrer(trouvees, code);
        if (!res.length && trouvees.length <= 15) res = trouvees.map(f => Object.assign({}, f, { score: 0 }));
      }
      if (n !== enCours) return;
      if (!res.length && !complet) throw 'incomplet';
      diag.trouvees = res.map(f => `${f.nom} (${f.score})`).slice(0, 10);
      const choix = choisir(res);
      if (choix) await ouvrirFiche(code, choix, res);
      else afficherListe(code, res, fiches.length);
    } catch (err) {
      if (n === enCours) gererErreur(code, err);
    }
  }
  async function ouvrirFiche(code, f, res) {
    statut(code, `Ouverture de la fiche <b>${escH(f.nom)}</b>…`);
    const fiche = await chargerFiche(f.url);
    afficherFiche(code, f, res, fiche);
  }
  function gererErreur(code, err) {
    diag.erreur = String((err && err.stack) || err);
    if (err === 'deconnecte') {
      if (!SUR_GBS) {
        const c = statut(code, `Connexion à GBS en cours dans un nouvel onglet… La fiche s'y affichera automatiquement.
          Ensuite, les recherches s'afficheront <b>directement ici</b>.`);
        ouvrirGBS(code, c);
      } else if (!/^\/outils\/?$/.test(location.pathname)) {
        GM_setValue('fcRequete', { code, ts: Date.now() });
        location.href = `${OUTILS_URL}#fc=${encodeURIComponent(code)}`;
      } else {
        statut(code, 'GBS indique que vous n\'êtes pas connecté : ouvrez GBS depuis le <b>portail GRP</b>, puis relancez la recherche.');
      }
      return;
    }
    if (err === 'format' || err === 'incomplet' || err === 'reseau') {
      if (!SUR_GBS) {
        const c = statut(code, err === 'reseau'
          ? 'GBS ne répond pas depuis cette page : la fiche va s\'afficher dans un onglet GBS.'
          : `GBS s'ouvre dans un nouvel onglet pour lire ${estCodeFC(code) ? 'la rubrique « Fiches critères »' : 'les rubriques « Circulaires » et « Fiches critères »'} (au plus une fois par jour).
            Ensuite, les recherches s'afficheront <b>directement ici</b>.`);
        ouvrirGBS(code, c);
      } else if (/^\/outils\/?$/.test(location.pathname)) {
        piloterOutils(code);
      } else {
        location.href = `${OUTILS_URL}#fc=${encodeURIComponent(code)}`;
      }
      return;
    }
    if (err === 'introuvable') {
      statut(code, `Cette fiche n'est plus disponible sur GBS. <a href="${OUTILS_URL}" target="_blank" rel="noopener">Ouvrir la Boîte à outils ↗</a>`);
      return;
    }
    statut(code, `Erreur pendant la recherche. <a href="${OUTILS_URL}" target="_blank" rel="noopener">Ouvrir la Boîte à outils GBS ↗</a><br>
      Cliquez sur « Copier le diagnostic » (en bas) et envoyez-le.`);
  }
  // Ouvre GBS dans un onglet ; la recherche est gardée 15 min (le temps de la connexion via GRP)
  function ouvrirGBS(code, zoneMessage) {
    GM_setValue('fcRequete', { code, ts: Date.now() });
    const url = `${OUTILS_URL}#fc=${encodeURIComponent(code)}`;
    const w = window.open(url, 'gbsFiches');
    if (w) { try { w.focus(); } catch (e) { /* ignoré */ } return; }
    // fenêtre bloquée (recherche lancée sans clic) : un clic suffit
    if (zoneMessage) {
      zoneMessage.innerHTML += `<div style="margin-top:10px"><a href="${escH(url)}" target="gbsFiches"
        style="display:inline-block;padding:8px 14px;background:${BLEU};color:#fff;border-radius:6px;font-weight:bold;text-decoration:none">Ouvrir GBS</a></div>`;
    }
  }
  const fcEnAttente = () => {
    const r = GM_getValue('fcRequete', null);
    return r && Date.now() - r.ts < 15 * 60 * 1000 ? r : null;
  };

  // Sur la Boîte à outils GBS : clic sur les rubriques utiles, lecture des lignes (toutes les années), puis recherche
  function menuRubrique(k) {
    const re = RUBRIQUES[k].re;
    const cands = [...document.querySelectorAll('a, button, li, [role="tab"], [role="button"], [onclick], div, span')]
      .filter(e => { const t = propre(e.textContent); return t.length < 60 && re.test(t); });
    const feuilles = cands.filter(e => !cands.some(c => c !== e && e.contains(c)));
    for (const f of feuilles) {
      const clic = f.closest('a, button, [role="tab"], [role="button"], [onclick], li');
      if (clic) return clic;
    }
    return feuilles[0] || null;
  }
  // Rubrique classée par année (accordéons 2021, 2022…) : on ouvre les années fermées
  function deplierAnnees() {
    const re = /^(19|20)\d{2}$/;
    const feuilles = [...document.querySelectorAll('button, a, h2, h3, h4, h5, h6, div, span, [role="button"]')]
      .filter(e => re.test(propre(e.textContent)) && ![...e.children].some(c => re.test(propre(c.textContent)))
        && !e.closest('table, nav, header, footer, select'));
    let n = 0;
    for (const f of feuilles) {
      const t = f.closest('[aria-expanded], [data-toggle], [data-bs-toggle], button, a, [role="button"]') || f;
      if (!t.getClientRects().length || anneeOuverte(t)) continue;
      t.click();
      n++;
    }
    return n;
  }
  function anneeOuverte(t) {
    const a = t.getAttribute('aria-expanded');
    if (a) return a === 'true';
    // sans aria-expanded : le bloc qui suit le titre est visible et contient des lignes
    for (let n = t, k = 0; n && k < 4; n = n.parentElement, k++) {
      const s = n.nextElementSibling;
      if (s) return s.getClientRects().length > 0 && !!s.querySelector('tr, a[href*="/outils/"]');
    }
    return false;
  }
  const attendre = ms => new Promise(ok => setTimeout(ok, ms));
  // attend que des documents absents de « avant » s'affichent, puis que leur nombre ne bouge plus
  async function stabiliser(avant, max) {
    const t0 = Date.now();
    const nouveaux = () => fichesDuDOMVivant().filter(f => !avant.has(f.id)).length;
    let n = nouveaux(), stable = 0;
    while (Date.now() - t0 < max && stable < 3) {
      await attendre(500);
      const n2 = nouveaux();
      stable = n2 === n && n2 > 0 ? stable + 1 : 0;
      n = n2;
    }
    return fichesDuDOMVivant();
  }
  async function piloterOutils(saisie) {
    statut(saisie, 'Lecture de la Boîte à outils GBS…');
    const rubLues = GM_getValue('fcRubriques', {});
    diag.pilote = {};
    // les rubriques s'affichent l'une à la place de l'autre : on garde ce qui a été lu dans chacune
    let toutes = await stabiliser(new Set(), 3000); // la page finit de se charger
    for (const k of rubriquesPour(saisie)) {
      const m = menuRubrique(k);
      const info = diag.pilote[k] = { menu: m ? m.outerHTML.slice(0, 300) : 'rubrique introuvable' };
      if (!m) continue;
      const avant = new Set(fichesDuDOMVivant().map(f => f.id));
      const attendu = +((propre(m.textContent).match(RUBRIQUES[k].re) || [])[1] || 0);
      const clic = GM_getValue('fcMenuClic', null);
      if (!(clic && clic.k === k && Date.now() - clic.ts < 60 * 1000)) {
        // si le clic change de page, la recherche reprend sur la nouvelle page (sans recliquer)
        GM_setValue('fcMenuClic', { k, ts: Date.now() });
        GM_setValue('fcRequete', { code: saisie, ts: Date.now() });
        m.scrollIntoView({ block: 'center' });
        m.click();
      }
      let vues = await stabiliser(avant, 8000);
      if (attendu && vues.filter(f => !avant.has(f.id)).length < 0.8 * attendu) {
        info.annees = deplierAnnees();
        if (info.annees) vues = await stabiliser(new Set(vues.map(f => f.id)), 8000);
      }
      const nouvelles = vues.filter(f => !avant.has(f.id));
      nouvelles.forEach(f => { f.rubrique = k; });
      toutes = fusionner(nouvelles, toutes);
      Object.assign(info, { attendu, lues: nouvelles.length });
      if (nouvelles.length) rubLues[k] = Date.now();
    }
    const fiches = fusionner(toutes, fichesDuDOMVivant());
    GM_deleteValue('fcRequete');
    GM_deleteValue('fcMenuClic');
    GM_setValue('fcRubriques', rubLues);
    if (fiches.length) memoriser(fiches);
    const res = filtrer(fiches, saisie);
    diag.pilote.total = fiches.length;
    const choix = choisir(res);
    if (choix) ouvrirFiche(saisie, choix, res).catch(err => gererErreur(saisie, err));
    else afficherListe(saisie, res, fiches.length);
  }
  // Mémorise les fiches affichées sur la Boîte à outils (pour les recherches faites ailleurs)
  function memoriserEnContinu() {
    let tours = 0, dernier = 0;
    const t = setInterval(() => {
      const fiches = fichesDuDOMVivant();
      if (fiches.length > dernier) { dernier = fiches.length; memoriser(fiches); }
      if (++tours > 90) clearInterval(t);
    }, 2000);
  }

  // ---------- Bouton « Fiche critère » (ElsaPro, GBS) ----------
  function boutonFC() {
    if (document.getElementById('fc-btn') || !document.body) return;
    const b = document.createElement('button');
    b.id = 'fc-btn';
    b.innerHTML = `Fiche critère · Circulaire <span style="font-weight:normal;font-size:10px;opacity:.85">v${escH(VERSION)}</span>`;
    b.title = 'Boîte à outils GBS : fiche critère (code bloquant SAGA, ex. 995A_93W5) ou circulaire (n° ou mots)';
    Object.assign(b.style, {
      // dans ElsaPro, à gauche du bouton DGI
      position: 'fixed', bottom: '20px', right: SUR_GBS ? '20px' : '150px', zIndex: 2147483647, padding: '10px 14px',
      background: BLEU, color: '#fff', border: 'none', borderRadius: '6px',
      font: 'bold 13px Arial', cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,.3)'
    });
    let sel = '';
    // la sélection est lue avant que le clic ne l'efface
    b.addEventListener('mousedown', () => { sel = String(window.getSelection ? window.getSelection() : ''); });
    b.onclick = () => ouvrirSaisie(sel);
    document.body.appendChild(b);
    if (!SUR_GBS) { confirmerMaj(); verifierMaj(); }
  }
  function ouvrirSaisie(selection) {
    document.getElementById('fc-saisie')?.remove();
    const box = document.createElement('div');
    box.id = 'fc-saisie';
    Object.assign(box.style, {
      position: 'fixed', bottom: '70px', right: SUR_GBS ? '20px' : '150px', zIndex: 2147483647, background: '#fff',
      border: `3px solid ${BLEU}`, borderRadius: '10px', padding: '12px', width: '320px',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)', font: '13px Arial', color: '#222', textAlign: 'left'
    });
    box.innerHTML = `
      <div style="font-weight:bold;margin-bottom:4px">Fiche critère ou circulaire</div>
      <div style="color:#555;font-size:12px;margin-bottom:8px">Code bloquant SAGA (ou la ligne copiée dans SAGA), n° de circulaire ou mots</div>
      <input data-fc="saisie" placeholder="ex. 995A_93W5, 391-2021, accord préalable"
        style="width:100%;box-sizing:border-box;padding:7px;font-size:14px;border:1px solid #aaa;border-radius:5px">
      <div style="display:flex;gap:6px;margin-top:8px">
        <button data-fc="go" style="flex:1;padding:7px;background:${BLEU};color:#fff;border:none;border-radius:5px;font-weight:bold;cursor:pointer">Chercher</button>
        <button data-fc="x" style="padding:7px 10px;border:1px solid #aaa;background:#fff;border-radius:5px;cursor:pointer">✕</button>
      </div>`;
    document.body.appendChild(box);
    const input = box.querySelector('[data-fc="saisie"]');
    input.value = codeDansPage(selection);
    const go = () => {
      const c = lireSaisie(input.value);
      if (cle(c).length < 2) { input.style.borderColor = '#d0021b'; return; }
      box.remove();
      chercher(c);
    };
    box.querySelector('[data-fc="go"]').onclick = go;
    box.querySelector('[data-fc="x"]').onclick = () => box.remove();
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') box.remove(); });
    setTimeout(() => { input.focus(); input.select(); }, 50);
  }

  // ---------- Mises à jour ----------
  const plusRecente = (a, b) => { // a > b ?
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    }
    return false;
  };
  function verifierMaj() {
    const cache = GM_getValue('fcMaj', null);
    // au plus une vérification toutes les 5 minutes (on garde la dernière réponse entre-temps)
    if (cache && Date.now() - cache.ts < 5 * 60 * 1000) { signalerMaj(cache.v); return; }
    GM_xmlhttpRequest({
      method: 'GET', url: `${SCRIPT_URL}?t=${Date.now()}`, timeout: 10000,
      headers: { 'Cache-Control': 'no-cache' },
      onload: r => {
        const m = (r.responseText || '').match(/@version\s+(\S+)/);
        if (!m) return;
        GM_setValue('fcMaj', { v: m[1], ts: Date.now() });
        signalerMaj(m[1]);
      }
    });
  }
  const styleBoutonBleu = { padding: '7px 12px', background: BLEU, color: '#fff', border: 'none', borderRadius: '5px', fontWeight: 'bold', cursor: 'pointer', marginRight: '6px' };
  const styleBoutonBlanc = { padding: '7px 12px', background: '#fff', border: '1px solid #aaa', borderRadius: '5px', cursor: 'pointer' };
  function fenetreMaj(id) {
    document.getElementById(id)?.remove();
    const d = document.createElement('div');
    d.id = id;
    Object.assign(d.style, {
      position: 'fixed', bottom: '70px', right: '20px', width: '300px', zIndex: 2147483647, background: '#fff',
      border: `3px solid ${BLEU}`, borderRadius: '10px', padding: '12px', font: '13px Arial', color: '#222',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)', textAlign: 'left'
    });
    return d;
  }
  // Après « Mettre à jour » : la nouvelle version ne s'applique qu'après un rafraîchissement de la page
  function popupF5(auto) {
    const d = fenetreMaj('fc-f5');
    d.innerHTML = auto
      ? `<div style="font-weight:bold;font-size:14px;margin-bottom:4px">Mise à jour</div>
        <div style="margin-bottom:10px">La page se rafraîchit dans <b data-fc="n">5</b> s pour activer la nouvelle version.</div>`
      : `<div style="font-weight:bold;font-size:14px;margin-bottom:4px">Dernière étape</div>
        <div style="margin-bottom:10px">Cliquez sur <b>« Mettre à jour »</b> dans l'onglet Tampermonkey, puis revenez ici :
        la page se rafraîchira toute seule.</div>`;
    let compte = null;
    if (auto) {
      let n = 5;
      compte = setInterval(() => {
        n--;
        const el = d.querySelector('[data-fc="n"]');
        if (el) el.textContent = n;
        if (n <= 0) { clearInterval(compte); location.reload(); }
      }, 1000);
    }
    const b = document.createElement('button');
    b.textContent = auto ? 'Maintenant' : 'Rafraîchir la page (F5)';
    Object.assign(b.style, styleBoutonBleu);
    b.onclick = () => location.reload();
    const x = document.createElement('button');
    x.textContent = auto ? 'Annuler' : 'Fermer';
    Object.assign(x.style, styleBoutonBlanc);
    x.onclick = () => { if (compte) clearInterval(compte); d.remove(); };
    d.append(b, x);
    document.body.appendChild(d);
  }
  // Une fois la page rafraîchie avec la nouvelle version : confirmation
  function confirmerMaj() {
    const avant = GM_getValue('fcVersionVue', '');
    GM_setValue('fcVersionVue', VERSION);
    if (!avant || !plusRecente(VERSION, avant)) return;
    const d = document.createElement('div');
    Object.assign(d.style, {
      position: 'fixed', bottom: '70px', right: '20px', zIndex: 2147483647, background: '#eef8ee',
      border: '3px solid #2e8b3a', borderRadius: '10px', padding: '10px 14px', font: 'bold 13px Arial',
      boxShadow: '0 6px 24px rgba(0,0,0,.25)'
    });
    d.textContent = `✓ Fiche critère mis à jour en version ${VERSION}`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 6000);
  }
  function signalerMaj(enLigne) {
    if (!plusRecente(enLigne, VERSION)) return;
    const b = document.getElementById('fc-btn');
    if (b && !b.dataset.maj) {
      b.dataset.maj = '1';
      b.innerHTML += ' <span title="Mise à jour disponible">⬆</span>';
      b.style.outline = '3px solid #ffd400';
    }
    // pop-up, sauf si « Plus tard » il y a moins de 4 h
    if (Date.now() - GM_getValue('fcMajPlusTard', 0) < 4 * 60 * 60 * 1000) return;
    if (document.getElementById('fc-maj')) return;
    const d = fenetreMaj('fc-maj');
    d.innerHTML = `<div style="font-weight:bold;font-size:14px;margin-bottom:4px">Mise à jour « Fiche critère » disponible</div>
      <div style="margin-bottom:10px">Nouvelle version <b>${escH(enLigne)}</b> (vous avez la ${escH(VERSION)}).<br>
      Cliquez sur « Mettre à jour », puis sur <b>« Mettre à jour »</b> dans l'onglet Tampermonkey : la page se rafraîchira toute seule.</div>`;
    const ok = document.createElement('button');
    ok.textContent = 'Mettre à jour';
    Object.assign(ok.style, styleBoutonBleu);
    ok.onclick = () => {
      // « ?v=… » : évite de recevoir une ancienne copie du script gardée en cache
      window.open(`${SCRIPT_URL}?v=${encodeURIComponent(enLigne)}-${Date.now()}`, '_blank');
      d.remove();
      popupF5();
      const retour = () => { if (document.visibilityState === 'visible') { popupF5(true); document.removeEventListener('visibilitychange', retour); } };
      document.addEventListener('visibilitychange', retour);
    };
    const tard = document.createElement('button');
    tard.textContent = 'Plus tard';
    Object.assign(tard.style, styleBoutonBlanc);
    tard.onclick = () => { GM_setValue('fcMajPlusTard', Date.now()); d.remove(); };
    d.append(ok, tard);
    document.body.appendChild(d);
  }

  // ---------- Connexion automatique à GBS via le portail GRP ----------
  // (même principe que DGI : seul GBS ouvert depuis GRP connecte la session)
  // Étape automatique : au plus une fois par recherche (évite les boucles)
  function etapeAuto(cleEtape) {
    const r = fcEnAttente();
    const id = r ? r.ts : 0;
    if (GM_getValue(cleEtape, -1) === id) return false;
    GM_setValue(cleEtape, id);
    return true;
  }
  function bandeau(id, html) {
    let d = document.getElementById(id);
    if (!d) {
      d = document.createElement('div');
      d.id = id;
      Object.assign(d.style, {
        position: 'fixed', bottom: '40px', left: '20px', zIndex: 2147483647, background: '#fff',
        border: `3px solid ${BLEU}`, borderRadius: '10px', padding: '10px 14px', font: '14px Arial', color: '#222',
        boxShadow: '0 6px 24px rgba(0,0,0,.35)', maxWidth: '380px', textAlign: 'left'
      });
      document.body.appendChild(d);
    }
    d.innerHTML = html;
    return d;
  }
  // Suit un lien dans le même onglet (un clic simulé vers un nouvel onglet serait bloqué par le navigateur)
  function suivre(el) {
    for (let k = 0; k < 3 && el.shadowRoot; k++) {
      const dedans = el.shadowRoot.querySelector('button, a[href], [role="button"], [role="link"], input[type="button"]');
      if (!dedans) break;
      el = dedans;
    }
    const a = el.closest ? el.closest('a') : null;
    const brut = (a && a.getAttribute('href')) || '';
    const href = (a && a.href) || '';
    const autrePage = /^https?:/i.test(href) && !/^\s*(#|javascript:)/i.test(brut)
      && href.split('#')[0] !== location.href.split('#')[0];
    if (autrePage) { location.href = href; return; }
    // si le portail ouvre GBS dans une nouvelle fenêtre, le navigateur la bloquerait : on l'ouvre ici à la place
    try { PAGE.open = function (u) { if (u) location.href = new URL(u, location.href).href; return null; }; } catch (e) { /* ignoré */ }
    try {
      const sc = document.createElement('script');
      sc.textContent = 'window.open=function(u){if(u)location.href=new URL(u,location.href).href;return null;};';
      (document.head || document.documentElement).appendChild(sc); sc.remove();
    } catch (e) { /* bloqué par la page : tant pis */ }
    const r = el.getBoundingClientRect();
    const opt = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(t => {
      try { el.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, opt)); } catch (e) { /* ignoré */ }
    });
    el.click();
  }
  // Tous les éléments de la page, y compris ceux cachés dans des composants (shadow DOM)
  function tousElements(racine = document, out = []) {
    for (const el of racine.querySelectorAll('*')) {
      out.push(el);
      if (el.shadowRoot) tousElements(el.shadowRoot, out);
    }
    return out;
  }
  // Bouton « Open » de la page Portail GBS : bouton classique ou composant du portail
  function trouverOpen() {
    const re = /^\s*(Open|Ouvrir)\s*$/i;
    const tous = tousElements();
    const classique = tous.find(e => e.matches('a, button, [role="button"], input[type="button"], input[type="submit"]')
      && (re.test(e.textContent || '') || re.test(e.value || '') || re.test(e.getAttribute('aria-label') || '')));
    if (classique) return classique;
    const feuille = tous.find(e => re.test(e.textContent || '') && ![...e.children].some(c => re.test(c.textContent || '')));
    if (feuille) return feuille;
    return tous.find(e => e.shadowRoot && re.test(e.textContent || '')) || null;
  }
  // Portail GRP : éléments dont le texte est exactement « Portail GBS »
  function textesPortailGBS() {
    const re = /^\s*Portail\s+GBS\s*$/i;
    return tousElements().filter(e => re.test(e.textContent || '') && ![...e.children].some(c => re.test(c.textContent || '')));
  }
  // Vrai si la page affichée est bien « Portail GBS » (le titre, pas l'entrée du menu de gauche)
  function titrePortailGBS(open) {
    const ro = open && open.getBoundingClientRect();
    return textesPortailGBS().some(e => {
      if (/^H[1-6]$/.test(e.tagName)) return true;
      const r = e.getBoundingClientRect();
      if (!r.width) return false;
      if (parseFloat(getComputedStyle(e).fontSize) >= 19) return true;
      return ro && r.bottom <= ro.top && r.left >= ro.left - 200 && ro.top - r.bottom < 250;
    });
  }
  // Entrée « Portail GBS » du menu de gauche, cliquable
  function menuPortailGBS() {
    for (const cible of textesPortailGBS()) {
      let n = cible;
      for (let k = 0; k < 6 && n; k++) {
        if (n.matches && n.matches('a, button, li, [role="button"], [role="link"], [role="menuitem"], [role="option"], [onclick], [tabindex]')) return n;
        n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
      }
      return cible;
    }
    return null;
  }
  function bandeauConnexion() {
    const d = bandeau('fc-connexion', `
      <div style="font-weight:bold;margin-bottom:6px">Fiche critère : connexion à GBS nécessaire</div>
      <ol style="margin:6px 0 8px;padding-left:20px;line-height:1.6">
        <li>Allez sur l'onglet du <b>portail GRP</b>.</li>
        <li>Ouvrez <b>GBS</b> depuis GRP, puis <b>« La Garantie »</b>.</li>
        <li>Le résultat s'affichera <b>tout seul</b> (pendant 15 minutes).</li>
      </ol>`);
    const b = document.createElement('button');
    b.textContent = 'Ouvrir le portail GRP';
    Object.assign(b.style, styleBoutonBleu);
    b.onclick = () => window.open(GRP_URL, '_blank');
    d.appendChild(b);
  }

  // ---------- Démarrage ----------
  if (SUR_GBS) {
    if (/\.pdf$/i.test(location.pathname)) return;
    const texte = (document.body && document.body.innerText) || '';
    if (/^\/403/.test(location.pathname) || /vous [êe]tes d[ée]connect[ée]/i.test(texte)) {
      // Pas connecté : seule une ouverture de GBS depuis le portail GRP connecte. On y va tout seul
      // (une fois par recherche) ; GRP -> GBS -> La Garantie -> fiche se font ensuite automatiquement.
      if (!fcEnAttente()) return;
      if (etapeAuto('fcAutoGrp')) {
        bandeau('fc-etape', '<b>Fiche critère :</b> connexion automatique via le portail GRP…');
        location.href = GRP_GBS_URL;
      } else {
        bandeauConnexion();
      }
      return;
    }
    boutonFC();
    if (/^\/outils/.test(location.pathname)) memoriserEnContinu();
    const lancer = () => {
      const h = (location.hash || '').match(/^#fc=(.+)$/);
      const att = fcEnAttente();
      let code = '';
      try { code = h ? decodeURIComponent(h[1]) : ''; } catch (e) { code = h ? h[1] : ''; }
      if (!code && att) code = att.code;
      if (att) GM_deleteValue('fcRequete');
      if (code) chercher(code);
    };
    lancer();
    window.addEventListener('hashchange', lancer);
  } else if (location.host === 'grp.global.volkswagenag.com') {
    // Portail GRP : si une recherche attend, on va sur « Portail GBS » et on clique sur « Open ».
    // Le portail change de page sans se recharger : on surveille la page en continu (40 s max).
    if (!fcEnAttente()) return;
    bandeau('fc-grp', '<b>Fiche critère :</b> ouverture automatique de GBS…');
    let n = 0, stable = 0, menuClique = 0;
    const t = setInterval(() => {
      n++;
      const open = trouverOpen();
      const surPageGBS = !!open && titrePortailGBS(open);
      stable = surPageGBS ? stable + 1 : 0;
      if (!surPageGBS && open && n >= 3 && n - menuClique >= 4 && menuClique < 30) {
        const m = menuPortailGBS();
        if (m) { menuClique = n; m.scrollIntoView({ block: 'center' }); suivre(m); }
      }
      if (stable >= 2) {
        open.style.outline = `4px solid ${BLEU}`; open.style.outlineOffset = '3px';
        if (etapeAuto('fcAutoOpen')) {
          bandeau('fc-grp', '<b>Fiche critère :</b> ouverture de GBS…');
          setTimeout(() => suivre(open), 400);
          setTimeout(() => bandeau('fc-grp', '<b>Fiche critère :</b> si GBS ne s\'est pas ouvert, cliquez sur <b>« Open »</b> (entouré en bleu) : la fiche s\'affichera toute seule.'), 4000);
        } else {
          bandeau('fc-grp', '<b>Fiche critère :</b> cliquez sur <b>« Open »</b> (entouré en bleu) : la fiche s\'affichera toute seule.');
        }
        clearInterval(t);
      } else if (!open && n === 2 && etapeAuto('fcAutoGbs')) {
        location.href = GRP_GBS_URL;
      }
      if (n > 40) {
        clearInterval(t);
        bandeau('fc-grp', '<b>Fiche critère :</b> ouvrez <b>Portail GBS</b> puis <b>« Open »</b> : la fiche s\'affichera toute seule.');
      }
    }, 1000);
  } else if (location.host.includes('outils-gbs.fr')) {
    // Page d'entrée GBS : si une recherche attend, on ouvre « La Garantie » tout seul
    if (!fcEnAttente()) return;
    bandeau('fc-prehome', '<b>Fiche critère :</b> ouverture automatique de « La Garantie »…');
    let n = 0;
    const t = setInterval(() => {
      const tous = [...document.querySelectorAll('a, [role="link"], [role="button"], button')];
      const lien = tous.find(a => /gbs-garantie\.fr/i.test(a.href || ''))
        || tous.find(a => /garantie/i.test(a.textContent || '') && (a.textContent || '').length < 60);
      if (lien) {
        clearInterval(t);
        lien.style.outline = `4px solid ${BLEU}`; lien.style.outlineOffset = '3px';
        if (etapeAuto('fcAutoGar')) setTimeout(() => suivre(lien), 500);
        else bandeau('fc-prehome', '<b>Fiche critère :</b> cliquez sur <b>« La Garantie »</b> (entouré en bleu) pour continuer.');
      } else if (++n > 15) {
        clearInterval(t);
        bandeau('fc-prehome', '<b>Fiche critère :</b> cliquez sur <b>« La Garantie »</b> pour continuer.');
      }
    }, 1000);
  } else if (location.host === 'ruizbf96-hash.github.io') {
    // Page « Fiche critère » (ouverte par le raccourci clavier depuis SAGA) : elle envoie l'évènement
    // « fc-chercher » avec le texte copié ; elle voit le script par data-fc.
    document.documentElement.setAttribute('data-fc', VERSION);
    document.addEventListener('fc-chercher', e => {
      const saisie = lireSaisie(String(e.detail || ''));
      if (saisie) chercher(saisie);
    });
    if (zonePage()) { confirmerMaj(); verifierMaj(); }
  } else {
    // ElsaPro recharge souvent son contenu : on revérifie régulièrement
    setInterval(boutonFC, 1500);
  }
})();
