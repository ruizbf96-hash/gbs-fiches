// ==UserScript==
// @name         DGI ETKA web
// @namespace    gea-garantie
// @version      1.0
// @description  Bouton DGI dans ETKAweb : lit le véhicule, cherche les fiches DG IDEAL par référence pièce ou libellé, et signale « DGI disponible » au clic sur une référence.
// @match        https://www.etka.com/etkaweb/*
// @match        https://www.gbs-garantie.fr/worksheets*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      www.gbs-garantie.fr
// @require      https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js
// @require      https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js
// @run-at       document-idle
// @noframes
// ==/UserScript==

// Même principe que le bouton DGI d'ElsaPro : le code est copié de gbs-fiches-auto.user.js (3.15), qui n'est pas modifié.
(function () {
  'use strict';

  const GBS_URL = 'https://www.gbs-garantie.fr/worksheets';
  const VERSION = '1.0';
  const PAGE = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ---------- Page des fiches GBS : mémoriser la liste ----------
  if (location.host === 'www.gbs-garantie.fr') {
    let tours = 0;
    const memo = setInterval(() => {
      const $ = PAGE.jQuery;
      const tbl = $ && $('table.dataTable');
      if (tbl && tbl.length && $.fn.dataTable.isDataTable(tbl[0])) {
        const dt = tbl.DataTable();
        const lignes = JSON.parse(JSON.stringify(dt.rows().data().toArray()))
          .map(x => Array.isArray(x) ? x : Object.values(x));
        if (lignes.length) {
          clearInterval(memo);
          GM_setValue('gbsLignes', { ts: Date.now(), lignes });
          try {
            const a = dt.ajax && dt.ajax.url && dt.ajax.url();
            if (a && typeof a === 'string') GM_setValue('gbsAjax', new URL(a, location.href).href);
          } catch (e) { /* pas de source de données séparée */ }
        }
      }
      if (++tours > 60) clearInterval(memo);
    }, 1000);
    return;
  }

  // ---------- ETKAweb : lecture du véhicule ----------
  // ETKAweb est construit en « shadow DOM » : il faut descendre dans chaque composant
  function tout(racine = document, out = []) {
    racine.querySelectorAll('*').forEach(e => { out.push(e); if (e.shadowRoot) tout(e.shadowRoot, out); });
    return out;
  }
  const texteProfond = n => n.nodeType === 3 ? n.textContent
    : [...(n.shadowRoot ? n.shadowRoot.childNodes : []), ...n.childNodes].map(texteProfond).join(' ');
  const propre = s => String(s || '').replace(/\s+/g, ' ').trim();

  // Moteur et boîte ne sont affichés que dans le panneau « Véhicule actif » : lus dès qu'il est ouvert, puis gardés par châssis
  function lirePanneau() {
    const els = tout();
    const titres = els.filter(e => e.classList.contains('headline-info'));
    if (!titres.length) return;
    // grille à deux colonnes : titre, titre, valeur, valeur → la valeur est deux cases après son titre
    const champs = {};
    titres.forEach(t => {
      const v = t.parentElement.nextElementSibling?.nextElementSibling;
      if (v && !v.querySelector('.headline-info')) champs[propre(t.textContent)] = propre(v.textContent);
    });
    const vin = vinAdresse();
    // apostrophe droite ou typographique selon la langue
    const lu = {};
    Object.keys(champs).forEach(t => { lu[t.replace(/’/g, "'")] = champs[t] === '-' ? '' : champs[t]; });
    const valeurs = {};
    PANNEAU.forEach(([k, titre]) => { if (lu[titre]) valeurs[k] = lu[titre]; });
    if (vin && Object.keys(valeurs).length) GM_setValue('etkaVeh', Object.assign({ vin }, valeurs));
  }
  // Champs du panneau « Informations du véhicule » repris dans la feuille : [clé, titre affiché par ETKA]
  const PANNEAU = [['libelle', 'Désignation de modèle'], ['production', 'Date de production'], ['annee', 'Année du modèle'],
    ['type', 'Type de vente'], ['moteur', 'Code d\'identification moteur'], ['boite', 'Code d\'identification boîte de vitesses'],
    ['transmission', 'Code d\'identification transmission'], ['equipement', 'Equipement'],
    ['toit', 'Couleur du toit / Code peinture'], ['couleur', 'Couleur extérieure / Code peinture'],
    ['mesures', 'Mesure(s) de terrain ouverte(s)'], ['catalogue', 'Catalogue']];
  const vinAdresse = () => (new URLSearchParams(location.search).get('vin') || '').toUpperCase();

  function marquesVin(vin) {
    const w = vin.slice(0, 3);
    if (w === 'TMB') return ['SKODA'];
    if (w === 'VSS') return ['SEAT', 'CUPRA'];
    if (['WAU', 'WUA', 'TRU', 'WA1'].includes(w)) return ['AUDI'];
    if (['WV1', 'WV2'].includes(w)) return ['VU', 'VW'];
    return ['VW'];
  }

  // Même objet véhicule que celui du script ElsaPro. Châssis et type de vente viennent de l'adresse,
  // moteur, boîte et le reste du panneau « Véhicule actif » (gardés par châssis)
  function lireVehicule() {
    const p = new URLSearchParams(location.search), vin = vinAdresse();
    if (vin.length !== 17) return null;
    lirePanneau();
    const memo = GM_getValue('etkaVeh', {}), d = memo.vin === vin ? memo : {};
    const type = (d.type || p.get('st') || '').toUpperCase();
    return { vin, marques: marquesVin(vin), modele: (type || vin.slice(6, 8)).slice(0, 2), modeleVin: vin.slice(6, 8),
      moteur: d.moteur || '', boite: d.boite || '', libelle: d.libelle || p.get('mName') || '', panneau: d };
  }

  // Petite zone de saisie (pas de prompt : la touche Entrée compte comme un clic,
  // donc Chrome ne bloque pas l'ouverture de GBS)
  function ouvrirSaisie(vDefaut) {
    document.getElementById('gbs-auto-saisie')?.remove();
    const veh = lireVehicule() || vDefaut;
    const box = document.createElement('div');
    box.id = 'gbs-auto-saisie';
    Object.assign(box.style, {
      position: 'fixed', bottom: '70px', right: '20px', zIndex: 2147483647, background: '#fff',
      border: '3px solid #f39200', borderRadius: '10px', padding: '12px', width: '320px',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)', font: '13px Arial'
    });
    box.innerHTML = `
      <div style="font-weight:bold;margin-bottom:4px">Code dommage, libellé ou référence</div>
      <div id="gbs-auto-veh" style="color:#555;font-size:12px;margin-bottom:8px"></div>
      <div id="gbs-auto-fiche" style="font-size:12px;margin-bottom:8px"></div>
      <input id="gbs-auto-input" placeholder="ex. 9450, clignotant, 2074137/11, 0P2121014M"
        style="width:100%;box-sizing:border-box;padding:7px;font-size:14px;border:1px solid #aaa;border-radius:5px">
      <div style="display:flex;gap:6px;margin-top:8px">
        <button id="gbs-auto-go" style="flex:1;padding:7px;background:#f39200;color:#fff;border:none;border-radius:5px;font-weight:bold;cursor:pointer">Chercher</button>
        <button id="gbs-auto-x" style="padding:7px 10px;border:1px solid #aaa;background:#fff;border-radius:5px;cursor:pointer">✕</button>
      </div>`;
    box.querySelector('#gbs-auto-veh').textContent =
      `${veh.libelle} – ${veh.modele} / ${veh.moteur} / ${veh.boite}`;
    const fiche = box.querySelector('#gbs-auto-fiche');
    [['vin', 'N° de châssis'], ...PANNEAU].forEach(([k, titre]) => {
      const valeur = k === 'vin' ? veh.vin : veh.panneau[k];
      if (!valeur) return;
      const l = document.createElement('div');
      l.textContent = titre.replace('Code d\'identification ', 'Code ') + ' : ' + valeur;
      fiche.appendChild(l);
    });
    if (!veh.moteur) fiche.append('Moteur et boîte : ouvrez « Véhicule actif » puis recliquez sur DGI.');
    // les frappes ne doivent pas déclencher les raccourcis d'ETKA
    ['keydown', 'keyup', 'keypress'].forEach(t => box.addEventListener(t, e => e.stopPropagation()));
    document.body.appendChild(box);
    const input = box.querySelector('#gbs-auto-input');
    const go = () => {
      const saisie = input.value.trim();
      if (!saisie) return;
      const estCode = /^[A-Za-z0-9]{4}$/.test(saisie) && /\d/.test(saisie);
      const p = new URLSearchParams({
        m: veh.marques.join(','), mo: veh.modele, mv: veh.modeleVin, e: veh.moteur, b: veh.boite, l: veh.libelle
      });
      if (estCode) p.set('c', saisie.toUpperCase()); else p.set('t', saisie);
      box.remove();
      const q = {
        marques: veh.marques, code: estCode ? saisie.toUpperCase() : '', texte: estCode ? '' : saisie,
        mots: estCode ? [] : norm(saisie).split(/\s+/).filter(Boolean),
        modele: veh.modele, modeleVin: veh.modeleVin, moteur: veh.moteur, boite: veh.boite, libelle: veh.libelle
      };
      chercherSurPlace(q, () => ouvrirGBS(p));
    };
    box.querySelector('#gbs-auto-go').onclick = go;
    box.querySelector('#gbs-auto-x').onclick = () => box.remove();
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') box.remove(); });
    setTimeout(() => input.focus(), 50);
  }

  function ouvrirGBS(p) {
    // gardé de côté au cas où GBS passe d'abord par la connexion GRP (l'adresse est alors perdue)
    GM_setValue('gbsRequete', { params: p.toString(), ts: Date.now() });
    console.info('[DGI] recherche mise en attente, ouverture de GBS');
    // onglet nommé : les recherches suivantes réutilisent l'onglet GBS déjà ouvert
    const w = window.open(`${GBS_URL}#gbs=${encodeURIComponent(p.toString())}`, 'gbsFiches');
    if (w) { try { w.focus(); } catch (e) { /* ignoré */ } }
    if (!w) alert('Le navigateur a bloqué l\'ouverture de GBS : autorisez les pop-ups pour ce site (icône à droite de la barre d\'adresse).');
  }

  // La liste des fiches est lue en arrière-plan avec la session GBS du navigateur, puis gardée 30 min.
  let lignesGBS = null, lignesTs = 0;
  function requeteGBS(url) {
    return new Promise((ok, ko) => GM_xmlhttpRequest({
      method: 'GET', url, timeout: 20000, anonymous: false,
      onload: r => ok(r), onerror: () => ko('reseau'), ontimeout: () => ko('reseau')
    }));
  }
  async function chargerLignesGBS() {
    if (lignesGBS && Date.now() - lignesTs < 30 * 60 * 1000) return lignesGBS;
    // copie de la liste mémorisée lors du dernier passage sur la page des fiches GBS (valable 3 jours)
    const copie = GM_getValue('gbsLignes', null);
    const copieOk = copie && copie.lignes && copie.lignes.length && Date.now() - copie.ts < 3 * 24 * 3600 * 1000;
    if (typeof GM_xmlhttpRequest !== 'undefined') {
      // mise à jour par l'adresse de données que GBS utilise (notée sur la page des fiches)
      const ajax = GM_getValue('gbsAjax', '');
      if (ajax && !(copieOk && Date.now() - copie.ts < 12 * 3600 * 1000)) {
        try {
          const rj = await requeteGBS(ajax);
          if (/vous [êe]tes d[ée]connect[ée]/i.test(rj.responseText || '') || rj.status === 403) throw 'deconnecte';
          const j = JSON.parse(rj.responseText);
          const data = Array.isArray(j) ? j : (j.data || j.aaData || []);
          const lignes = data.map(x => Array.isArray(x) ? x : Object.values(x));
          if (lignes.length) { memoriserLignes(lignes); return lignes; }
        } catch (e) { if (e === 'deconnecte' && !copieOk) throw e; }
      }
    }
    if (copieOk) { lignesGBS = copie.lignes; lignesTs = Date.now(); return lignesGBS; }
    if (typeof GM_xmlhttpRequest === 'undefined') throw 'indisponible';
    const r = await requeteGBS(GBS_URL);
    const html = r.responseText || '';
    if (/\/403/.test(r.finalUrl || '') || r.status === 403 || /vous [êe]tes d[ée]connect[ée]/i.test(html)) throw 'deconnecte';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let lignes = [...doc.querySelectorAll('table tbody tr')]
      .map(tr => [...tr.cells].map(td => td.innerHTML))
      .filter(c => c.length >= 4 && /-/.test(c[0].replace(/<[^>]*>/g, '')));
    if (!lignes.length) {
      // tableau rempli par JavaScript : on cherche l'adresse des données dans la page
      const m = html.match(/["']?(?:ajax|sAjaxSource|url)["']?\s*[:=]\s*["']([^"']*(?:worksheet|fiche)[^"']*)["']/i);
      if (!m) throw 'format';
      const rj = await requeteGBS(new URL(m[1], GBS_URL).href);
      let j; try { j = JSON.parse(rj.responseText); } catch (e) { throw 'format'; }
      const data = Array.isArray(j) ? j : (j.data || j.aaData || []);
      lignes = data.map(x => Array.isArray(x) ? x : Object.values(x));
    }
    if (!lignes.length) throw 'format';
    memoriserLignes(lignes);
    return lignes;
  }
  function memoriserLignes(lignes) {
    lignesGBS = lignes; lignesTs = Date.now();
    GM_setValue('gbsLignes', { ts: Date.now(), lignes });
  }

  function messagePanneau(html) {
    document.getElementById('gbs-auto-panel')?.remove();
    const d = document.createElement('div');
    d.id = 'gbs-auto-panel';
    Object.assign(d.style, {
      position: 'fixed', top: '20px', right: '20px', width: '420px', zIndex: 2147483647, background: '#fff',
      border: '3px solid #d0021b', borderRadius: '10px', boxShadow: '0 6px 24px rgba(0,0,0,.35)',
      font: '14px Arial', padding: '14px'
    });
    d.innerHTML = html + '<span id="gbs-auto-close" style="position:absolute;top:8px;right:12px;cursor:pointer;font-size:18px">✕</span>';
    document.body.appendChild(d);
    d.querySelector('#gbs-auto-close').onclick = () => d.remove();
    return d;
  }
  async function chercherSurPlace(q, secours) {
    messagePanneau('<b>Fiches GBS</b> – recherche en cours…');
    try {
      const lignes = await chargerLignesGBS();
      afficherOuPdf(q, lignes, q2 => chercherSurPlace(q2, secours));
    } catch (err) {
      if (err === 'deconnecte') {
        // pas connecté à GBS : l'onglet GBS va se connecter tout seul via GRP, puis afficher les fiches
        messagePanneau(`<b>Fiches GBS</b><div style="margin-top:6px">Connexion à GBS en cours dans un nouvel onglet…
          Les fiches s'y afficheront automatiquement. Les prochaines recherches s'afficheront <b>directement ici</b>.</div>`);
        secours();
      } else {
        // liste pas encore connue : on ouvre GBS comme avant ; la page des fiches mémorisera la liste
        messagePanneau(`<b>Fiches GBS</b><div style="margin-top:6px">Première utilisation : DGI ouvre GBS une fois pour
          mémoriser la liste des fiches. Les prochaines recherches s'afficheront <b>directement ici</b>.</div>`);
        console.info('[DGI] recherche sur place impossible (' + err + '), ouverture de GBS');
        secours();
      }
    }
  }

  const testActif = () => document.documentElement.hasAttribute('data-dgi-etka-test');
  function boutonElsa() {
    if (testActif()) return;
    if (document.getElementById('gbs-auto-btn')) return;
    const v = lireVehicule();
    if (!v) return;
    const b = document.createElement('button');
    b.id = 'gbs-auto-btn';
    b.innerHTML = `DGI <span style="font-weight:normal;font-size:10px;opacity:.85">v${VERSION}</span>`;
    b.title = `${v.marques[0]} · modèle ${v.modele} · moteur ${v.moteur} · boîte ${v.boite}`;
    Object.assign(b.style, {
      position: 'fixed', bottom: '90px', right: '20px', zIndex: 2147483647, padding: '10px 16px',
      background: '#d0021b', color: '#fff', border: 'none', borderRadius: '6px',
      font: 'bold 13px Arial', cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,.3)'
    });
    b.onclick = () => ouvrirSaisie(v);
    document.body.appendChild(b);
  }

  function decouper(nom) {
    const f = nom.replace(/\.pdf$/i, '').split('-');
    return {
      marque: f[0] || '', dommage: f[1] || '', modele: f[2] || '', moteur: f[3] || '',
      avarie: f[4] || '', reparation: f[5] || '', emplacement: f[6] || '', tpi: f[7] || '',
      boite: f[8] || '', suffixe: f.slice(9).join('-')
    };
  }
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[´'’.]/g, ' ').toLowerCase();
  const ok = (champFiche, valeur) => !champFiche || !valeur || champFiche.toUpperCase() === valeur.toUpperCase();
  // Modèle de la fiche (CD, E2, AX…) = 2 premiers caractères du code type du véhicule
  function okModele(champFiche, q) {
    const f = String(champFiche || '').toUpperCase().slice(0, 2);
    const m = String(q.modele || q.modeleVin || '').toUpperCase().slice(0, 2);
    return !f || !m || f === m;
  }

  // Garde les fiches applicables au véhicule. Une ligne = [nom, ?, libellé, lien, ?, ?, MAJ] (HTML des cellules)
  // Référence saisie : n° TPI (2074137/11), référence pièce (0P2 121 014 M),
  // fonction assistée (J428_4M_44_____7_0509_21_acc_justage_00021)…
  const compact = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function estReference(t) {
    t = String(t || '').trim();
    return /^[A-Za-z0-9\s\/_.\-]+$/.test(t) && compact(t).length >= 6 && (compact(t).match(/\d/g) || []).length >= 3;
  }
  // Formes cherchées : la référence entière, et le n° TPI sans sa version (2074137/11 → 2074137)
  function formesReference(t) {
    const f = [compact(t)];
    const tpi = String(t).trim().match(/^(\d{6,})\s*\/\s*\d{1,3}$/);
    if (tpi) f.push(tpi[1]);
    return f;
  }

  function filtrer(lignes, q) {
    const res = [];
    const ref = !q.code && estReference(q.texte) ? formesReference(q.texte) : null;
    lignes.forEach(r => {
      const nom = String(r[0]).replace(/<[^>]*>/g, '').trim();
      const f = decouper(nom);
      if (!q.marques.includes(f.marque.toUpperCase())) return;
      const libelleFiche = String(r[2] || '').replace(/<[^>]*>/g, '');
      if (q.code) {
        if (f.dommage.toUpperCase() !== q.code) return;
      } else if (ref) {
        // cherchée dans le nom de la fiche et dans toutes les colonnes (libellé, TPI, pièces, fonctions…)
        const tout = compact(r.map(c => String(c == null ? '' : c).replace(/<[^>]*>/g, ' ')).join(' '));
        if (!ref.some(x => tout.includes(x))) return;
      } else {
        const lib = norm(libelleFiche);
        if (!q.mots.every(w => lib.includes(w))) return;
      }
      if (!okModele(f.modele, q) || !ok(f.moteur, q.moteur) || !ok(f.boite, q.boite)) return;
      const lienBrut = String(r[3] || '');
      let lien = (lienBrut.match(/href="([^"]+)"/) || [])[1] || lienBrut.replace(/<[^>]*>/g, '').trim()
        || `${GBS_URL}/${nom}`;
      try { lien = new URL(lien.replace(/&amp;/g, '&'), 'https://www.gbs-garantie.fr/').href; } catch (e) { /* garder tel quel */ }
      // score : plus la fiche est précise, plus elle remonte
      const score = (f.modele ? 4 : 0) + (f.moteur ? 2 : 0) + (f.boite ? 1 : 0);
      res.push({ nom, f, lien: lien.replace(/^http:/, 'https:'), libelle: libelleFiche,
        maj: String(r[6] || '').replace(/<[^>]*>/g, ''), score });
    });
    res.sort((a, b) => a.f.dommage.localeCompare(b.f.dommage) || b.score - a.score || a.nom.localeCompare(b.nom));
    return res;
  }

  // ---------- Recherche dans le texte des PDF (référence pièce, fonction assistée…) ----------
  // Seules les fiches applicables au véhicule (marque, modèle, moteur, boîte) sont lues.
  // Le texte de chaque PDF est gardé en mémoire (clé : nom + date de MAJ) : la recherche suivante est immédiate.
  const PDF_CACHE = 'gbsPdfTexte';
  let cachePdf = null;
  function lireCachePdf() { return cachePdf || (cachePdf = GM_getValue(PDF_CACHE, {}) || {}); }
  function ecrireCachePdf() {
    const c = lireCachePdf(), cles = Object.keys(c);
    if (cles.length > 4000) cles.sort((a, b) => c[a].ts - c[b].ts).slice(0, cles.length - 4000).forEach(k => delete c[k]);
    GM_setValue(PDF_CACHE, c);
  }
  function telechargerPdf(url) {
    return new Promise((ok, ko) => GM_xmlhttpRequest({
      method: 'GET', url, responseType: 'arraybuffer', timeout: 45000,
      onload: r => {
        const b = new Uint8Array(r.response || new ArrayBuffer(0));
        const debut = String.fromCharCode.apply(null, b.subarray(0, 1024));
        if (r.status === 401 || r.status === 403 || /<html|déconnecté|deconnecte/i.test(debut)) return ko('deconnecte');
        if (r.status >= 400 || debut.indexOf('%PDF') < 0) return ko('format');
        ok(b);
      },
      onerror: () => ko('reseau'), ontimeout: () => ko('reseau')
    }));
  }
  async function textePdf(octets) {
    const lib = (typeof pdfjsLib !== 'undefined' && pdfjsLib) || globalThis.pdfjsLib || window.pdfjsLib;
    if (!lib) throw 'pdfjs';
    const doc = await lib.getDocument({ data: octets, isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
    let t = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const c = await page.getTextContent();
      t += c.items.map(x => x.str).join(' ') + ' ';
    }
    doc.destroy();
    return t;
  }

  async function afficherOuPdf(q, lignes, relance) {
    const res = filtrer(lignes, q);
    const ref = !q.code && estReference(q.texte) ? formesReference(q.texte) : null;
    if (!ref) { afficher(q, res, relance); return; }
    // fiches applicables au véhicule, quel que soit le code dommage, pas déjà trouvées par leur nom
    const dejaVu = new Set(res.map(x => x.nom));
    const candidats = filtrer(lignes, Object.assign({}, q, { code: '', texte: '', mots: [] })).filter(x => !dejaVu.has(x.nom));
    const cache = lireCachePdf();
    const trouves = [];
    let fait = 0, nonLus = 0, arret = '', nouveaux = 0;
    const panneau = messagePanneau(`<b>Fiches GBS</b> – recherche de <b>« ${String(q.texte).replace(/[&<>"]/g, '')} »</b>
      dans les PDF des fiches du véhicule…<div style="margin-top:8px;background:#eee;border-radius:4px;height:10px">
      <div id="gbs-auto-pdf-barre" style="height:10px;width:0;background:#f39200;border-radius:4px"></div></div>
      <div id="gbs-auto-pdf-n" style="margin-top:4px;font-size:12px;color:#555">0 / ${candidats.length} fiches</div>`);
    const maj = () => {
      const b = document.getElementById('gbs-auto-pdf-barre'), n = document.getElementById('gbs-auto-pdf-n');
      if (b) b.style.width = Math.round(100 * fait / Math.max(1, candidats.length)) + '%';
      if (n) n.textContent = `${fait} / ${candidats.length} fiches · ${trouves.length} trouvée(s)`;
    };
    let i = 0;
    const suivant = async () => {
      while (i < candidats.length && !arret) {
        if (!document.body.contains(panneau)) { arret = 'annule'; break; } // fermé par l'utilisateur
        const x = candidats[i++];
        const cle = x.nom + '|' + x.maj;
        let txt = cache[cle] && cache[cle].t;
        if (txt == null) {
          try {
            txt = compact(await textePdf(await telechargerPdf(x.lien)));
            cache[cle] = { t: txt, ts: Date.now() };
            if (++nouveaux % 10 === 0) ecrireCachePdf();
          } catch (e) {
            if (e === 'deconnecte' || e === 'pdfjs') { arret = e; break; }
            console.warn('[DGI] PDF illisible', x.nom, e);
            nonLus++; txt = '';
          }
        }
        if (txt && ref.some(r => txt.includes(r))) trouves.push(Object.assign({}, x, { pdf: true }));
        fait++; maj();
      }
    };
    await Promise.all([suivant(), suivant(), suivant()]);
    if (nouveaux) ecrireCachePdf();
    if (arret === 'annule') return;
    afficher(q, res.concat(trouves), relance, arret === 'deconnecte'
      ? 'GBS n\'est pas connecté : les PDF n\'ont pas pu être lus. Ouvrez une fiche (la connexion se fait toute seule), puis relancez la recherche.'
      : arret === 'pdfjs' ? 'Lecture des PDF indisponible (module PDF non chargé) : réinstallez DGI.'
      : (nonLus ? nonLus + ' PDF illisible(s).' : `Recherche faite dans le texte des ${candidats.length} fiches du véhicule.`));
  }

  function afficher(q, res, relance, note) {
    document.getElementById('gbs-auto-panel')?.remove();
    const d = document.createElement('div');
    d.id = 'gbs-auto-panel';
    Object.assign(d.style, {
      position: 'fixed', top: '20px', right: '20px', width: '560px', maxHeight: '80vh', overflow: 'auto',
      zIndex: 2147483646, background: '#fff', border: '3px solid #f39200', borderRadius: '10px',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)', font: '13px Arial', padding: '14px'
    });
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const restr = f => [
      f.avarie && `avarie ${f.avarie}`, f.reparation && `répar. ${f.reparation}`,
      f.emplacement && `empl. ${f.emplacement}`, f.tpi && `TPI ${f.tpi}`, f.suffixe && f.suffixe
    ].filter(Boolean).join(' · ') || 'aucune autre restriction';
    d.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b style="font-size:15px">${res.length ? '✔ DGI disponible · ' : ''}Fiches GBS – ${esc(q.marques.join('/'))} ${esc(q.code || '« ' + q.texte + ' »')} (${res.length})</b>
        <span id="gbs-auto-close" style="cursor:pointer;font-size:18px">✕</span>
      </div>
      <div style="color:#555;margin:4px 0 10px">${esc(q.libelle)} · modèle <b>${esc(q.modele)}</b> · moteur <b>${esc(q.moteur)}</b> · boîte <b>${esc(q.boite)}</b></div>
      ${note ? `<div style="padding:6px 10px;margin-bottom:6px;background:#eef5ff;font-size:12px">${esc(note)}</div>` : ''}
      ${res.length ? '' : '<div style="padding:10px;background:#fff3e0">Aucune fiche applicable trouvée.</div>'}
      ${res.map(x => `
        <div style="border-top:1px solid #eee;padding:8px 0">
          <a href="${esc(x.lien)}" target="_blank" data-fiche="1" style="font-weight:bold;color:#0a4b9c">${esc(x.nom)}</a>${x.pdf ? ' <span style="font-size:11px;background:#e6f4ea;color:#137333;padding:1px 6px;border-radius:8px">trouvée dans le PDF</span>' : ''}
          <div style="color:#333"><b>${esc(x.f.dommage)}</b> – ${esc(x.libelle)}</div>
          <div style="color:#777;font-size:12px">À vérifier : ${esc(restr(x.f))} · MAJ ${esc(x.maj)}</div>
        </div>`).join('')}
      <div style="margin-top:10px;font-size:11px;color:#888">Champ vide dans le nom = applicable à toutes les valeurs. Vérifier les critères d'application de la fiche.</div>
      <div style="border-top:2px solid #f39200;margin-top:12px;padding-top:10px">
        <div style="font-weight:bold;margin-bottom:6px">Nouvelle recherche (même véhicule)</div>
        <div style="display:flex;gap:6px">
          <input id="gbs-auto-new" placeholder="code dommage, libellé, n° TPI, réf. pièce, fonction assistée"
            style="flex:1;padding:7px;font-size:14px;border:1px solid #aaa;border-radius:5px">
          <button id="gbs-auto-new-go" style="padding:7px 14px;background:#f39200;color:#fff;border:none;border-radius:5px;font-weight:bold;cursor:pointer">Chercher</button>
        </div>
      </div>`;
    document.body.appendChild(d);
    d.querySelector('#gbs-auto-close').onclick = () => d.remove();
    // Ouverture d'une fiche depuis ElsaPro : si GBS n'est pas connecté, la connexion automatique se fera puis le PDF s'ouvrira
    if (!location.host.includes('gbs-garantie.fr')) {
      d.querySelectorAll('a[data-fiche]').forEach(a => a.addEventListener('click', () => {
        GM_setValue('gbsPdf', { url: a.href, ts: Date.now() });
      }));
    }
    // Nouvelle recherche sur place, sans ouvrir de fenêtre
    const champ = d.querySelector('#gbs-auto-new');
    const relancer = () => {
      const saisie = champ.value.trim();
      if (!saisie) return;
      const estCode = /^[A-Za-z0-9]{4}$/.test(saisie) && /\d/.test(saisie);
      const q2 = Object.assign({}, q, {
        code: estCode ? saisie.toUpperCase() : '',
        texte: estCode ? '' : saisie,
        mots: estCode ? [] : norm(saisie).split(/\s+/).filter(Boolean)
      });
      // met l'adresse à jour sans recharger la page (replaceState ne déclenche pas hashchange)
      const p = new URLSearchParams({ m: q2.marques.join(','), mo: q2.modele, mv: q2.modeleVin || '', e: q2.moteur, b: q2.boite, l: q2.libelle });
      if (estCode) p.set('c', q2.code); else p.set('t', q2.texte);
      if (location.host.includes('gbs-garantie.fr')) {
        history.replaceState(null, '', `${location.pathname}#gbs=${encodeURIComponent(p.toString())}`);
      }
      relance(q2);
      document.getElementById('gbs-auto-new')?.focus();
    };
    d.querySelector('#gbs-auto-new-go').onclick = relancer;
    champ.addEventListener('keydown', e => { if (e.key === 'Enter') relancer(); });
    d.scrollTop = d.scrollHeight;

    champ.focus();
  }

  // ---------- En plus : clic sur une référence pièce dans ETKA ----------
  document.addEventListener('click', e => {
    const cible = e.composedPath().find(n => n.nodeType === 1 && (n.hasAttribute('data-is-partnumber') || n.classList.contains('partnumber-col')));
    const veh = cible && !testActif() && lireVehicule();
    if (!veh) return;
    const reference = propre(texteProfond(cible));
    if (!estReference(reference)) return;
    const p = new URLSearchParams({ m: veh.marques.join(','), mo: veh.modele, mv: veh.modeleVin, e: veh.moteur, b: veh.boite, l: veh.libelle, t: reference });
    chercherSurPlace(Object.assign({ code: '', texte: reference, mots: norm(reference).split(/\s+/).filter(Boolean) }, veh), () => ouvrirGBS(p));
  }, true);

  setInterval(() => {
    if (vinAdresse()) lirePanneau();
    boutonElsa();
  }, 1500);
})();
