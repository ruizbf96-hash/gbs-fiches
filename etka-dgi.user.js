// ==UserScript==
// @name         DGI ETKA web
// @namespace    gea-garantie
// @version      0.2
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

// Copie des fonctions de recherche de gbs-fiches-auto.user.js (3.15), qui n'est pas modifié.
(function () {
  'use strict';

  const GBS_URL = 'https://www.gbs-garantie.fr/worksheets';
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

  // ---------- Liste des fiches, filtre, texte des PDF (copie) ----------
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

  // ---------- ETKAweb : véhicule ----------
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

  // Châssis, désignation et type de vente sont dans l'adresse de la page
  function lireVehicule() {
    const p = new URLSearchParams(location.search), vin = vinAdresse();
    if (vin.length !== 17) return null;
    const memo = GM_getValue('etkaVeh', {});
    const v = { vin, libelle: p.get('mName') || '', type: (p.get('st') || '').toUpperCase(), annee: p.get('mY') || '', moteur: '', boite: '' };
    return memo.vin === vin ? Object.assign(v, memo) : v;
  }

  function requete(v, texte) {
    texte = propre(texte);
    const code = /^(?=.*\d)[A-Za-z0-9]{4}$/.test(texte) ? texte.toUpperCase() : '';
    return { marques: marquesVin(v.vin), code, texte: code ? '' : texte,
      mots: code ? [] : norm(texte).split(/\s+/).filter(Boolean),
      modele: v.type.slice(0, 2) || v.vin.slice(6, 8), modeleVin: v.vin.slice(6, 8),
      moteur: v.moteur, boite: v.boite, libelle: v.libelle };
  }

  // Renvoie { fiches, incomplet } ; incomplet = raison pour laquelle tous les PDF n'ont pas pu être lus
  async function rechercher(q, progres, actif) {
    const lignes = await chargerLignesGBS();
    const fiches = filtrer(lignes, q);
    const ref = !q.code && estReference(q.texte) ? formesReference(q.texte) : null;
    if (!ref) return { fiches, incomplet: '' };
    const deja = new Set(fiches.map(x => x.nom));
    const candidats = filtrer(lignes, Object.assign({}, q, { code: '', texte: '', mots: [] })).filter(x => !deja.has(x.nom));
    const cache = lireCachePdf();
    let i = 0, fait = 0, nonLus = 0, nouveaux = 0, arret = '';
    const suivant = async () => {
      while (i < candidats.length && !arret && actif()) {
        const x = candidats[i++], cle = x.nom + '|' + x.maj;
        let txt = cache[cle] && cache[cle].t;
        if (txt == null) {
          try {
            txt = compact(await textePdf(await telechargerPdf(x.lien)));
            cache[cle] = { t: txt, ts: Date.now() };
            if (++nouveaux % 10 === 0) ecrireCachePdf();
          } catch (e) {
            if (e === 'deconnecte' || e === 'pdfjs') { arret = e; break; }
            nonLus++; txt = '';
          }
        }
        if (txt && ref.some(r => txt.includes(r))) fiches.push(Object.assign({}, x, { pdf: true }));
        progres(++fait, candidats.length);
      }
    };
    await Promise.all([suivant(), suivant(), suivant()]);
    if (nouveaux) ecrireCachePdf();
    const incomplet = arret === 'deconnecte' ? 'GBS n\'est pas connecté : les PDF n\'ont pas pu être lus.'
      : arret === 'pdfjs' ? 'Lecture des PDF indisponible.' : nonLus ? nonLus + ' PDF illisible(s).' : '';
    return { fiches, incomplet };
  }

  // ---------- ETKAweb : interface ----------
  function el(tag, style, texte) {
    const e = document.createElement(tag);
    if (style) e.style.cssText = style;
    if (texte != null) e.textContent = texte;
    return e;
  }
  const BOITE = 'position:fixed;z-index:2147483647;background:#fff;border:3px solid #d0021b;border-radius:10px;padding:12px;font:13px Arial;color:#222;box-shadow:0 6px 24px rgba(0,0,0,.35);';
  const BOUTON = 'padding:7px 12px;background:#d0021b;color:#fff;border:0;border-radius:5px;font-weight:bold;cursor:pointer;';
  let tour = 0;

  function ouvrirGBS() { window.open(GBS_URL, 'gbsFiches'); }

  async function lancer(v, texte, zone) {
    const moi = ++tour, actif = () => moi === tour && zone.isConnected;
    const etat = el('div', 'margin:6px 0;font-weight:bold', 'Recherche DGI « ' + texte + ' »…');
    zone.replaceChildren(etat);
    try {
      const r = await rechercher(requete(v, texte), (n, t) => { if (actif()) etat.textContent = 'Lecture des fiches ' + n + ' / ' + t + '…'; }, actif);
      if (!actif()) return;
      etat.textContent = r.fiches.length ? '✔ DGI disponible (' + r.fiches.length + ') : ' + texte
        : r.incomplet ? 'Recherche incomplète : ' + texte : 'Aucune DGI trouvée : ' + texte;
      etat.style.color = r.fiches.length ? '#0a7d28' : '#222';
      r.fiches.forEach(x => {
        const d = el('div', 'margin:6px 0;border-top:1px solid #ddd;padding-top:6px');
        const a = el('a', 'font-weight:bold;color:#0645ad', x.nom + (x.pdf ? ' (trouvée dans le PDF)' : ''));
        a.href = x.lien; a.target = '_blank';
        d.append(a, el('div', '', x.f.dommage + ' · ' + x.libelle));
        zone.appendChild(d);
      });
      if (r.incomplet) zone.append(el('div', 'margin:6px 0;color:#a00', r.incomplet), bouton('Ouvrir GBS', ouvrirGBS));
      if (!v.moteur || !v.boite) zone.appendChild(el('div', 'color:#777;font-size:12px', 'Moteur/boîte non lus : ouvrez « Véhicule actif » une fois pour affiner.'));
    } catch (e) {
      if (!actif()) return;
      etat.textContent = 'Liste des fiches indisponible : connectez-vous à GBS et ouvrez la page des fiches une fois, puis recommencez.';
      zone.appendChild(bouton('Ouvrir GBS', ouvrirGBS));
      console.warn('[DGI ETKA]', e);
    }
  }
  function bouton(texte, action) { const b = el('button', BOUTON + 'margin:4px 4px 0 0', texte); b.onclick = action; return b; }

  // La « feuille » : données véhicule remplies, puis recherche par référence pièce ou libellé
  function feuille(reference) {
    document.getElementById('dgi-etka')?.remove();
    lirePanneau();
    const v = lireVehicule();
    const p = el('div', BOITE + 'top:70px;right:20px;width:360px;max-height:80vh;overflow:auto');
    p.id = 'dgi-etka';
    const fermer = el('span', 'float:right;cursor:pointer;font-size:18px', '✕'); fermer.onclick = () => p.remove();
    p.append(fermer, el('div', 'font-weight:bold;font-size:15px;margin-bottom:6px', 'DGI · ETKAweb'));
    const champs = {};
    [['vin', 'N° de châssis'], ...PANNEAU.map(([k, titre]) => [k, titre.replace('Code d\'identification ', 'Code ')]),
      ['reference', 'Référence pièce'], ['texte', 'Libellé']].forEach(([k, nom]) => {
      const l = el('label', 'display:flex;gap:6px;margin:3px 0;align-items:center');
      const i = el('input', 'flex:1;padding:3px 5px;border:1px solid #bbb;border-radius:4px');
      i.value = k === 'reference' ? reference || '' : (v && v[k]) || '';
      l.append(el('span', 'width:130px', nom), i); p.appendChild(l); champs[k] = i;
    });
    const zone = el('div');
    // « Véhicule actif » ouvert après la feuille : les cases encore vides se remplissent toutes seules
    p.completer = () => {
      const lu = lireVehicule();
      if (lu && lu.vin === champs.vin.value) Object.keys(champs).forEach(k => { if (!champs[k].value && lu[k]) champs[k].value = lu[k]; });
    };
    const chercher = k => {
      const t = propre(champs[k].value), vin = champs.vin.value.trim().toUpperCase();
      if (vin.length !== 17) { zone.textContent = 'Ouvrez un véhicule dans ETKA (châssis de 17 caractères).'; return; }
      if (!t) { zone.textContent = 'Remplissez la référence ou le libellé.'; return; }
      lancer({ vin, libelle: champs.libelle.value, type: champs.type.value.trim().toUpperCase(),
        moteur: champs.moteur.value.trim(), boite: champs.boite.value.trim() }, t, zone);
    };
    champs.reference.onkeydown = e => { if (e.key === 'Enter') chercher('reference'); };
    champs.texte.onkeydown = e => { if (e.key === 'Enter') chercher('texte'); };
    p.append(bouton('Chercher par référence', () => chercher('reference')), bouton('Chercher par libellé', () => chercher('texte')), zone);
    // les frappes ne doivent pas déclencher les raccourcis d'ETKA
    ['keydown', 'keyup', 'keypress'].forEach(t => p.addEventListener(t, e => e.stopPropagation()));
    document.body.appendChild(p);
    return { champs, chercher };
  }

  // Clic sur une référence pièce dans ETKA : on laisse ETKA faire, et on dit si une DGI existe
  document.addEventListener('click', e => {
    const cible = e.composedPath().find(n => n.nodeType === 1 && (n.hasAttribute('data-is-partnumber') || n.classList.contains('partnumber-col')));
    if (!cible || !lireVehicule()) return;
    const reference = propre(texteProfond(cible));
    if (estReference(reference)) feuille(reference).chercher('reference');
  }, true);

  setInterval(() => {
    const ouverte = document.getElementById('dgi-etka'), memo = GM_getValue('etkaVeh', {});
    if (vinAdresse() && (ouverte || memo.vin !== vinAdresse() || !memo.production)) lirePanneau();
    ouverte?.completer?.();
    if (!document.getElementById('dgi-etka-btn') && document.body) {
      const b = el('button', BOUTON + 'position:fixed;right:20px;bottom:90px;z-index:2147483647;padding:10px 18px', 'DGI');
      b.id = 'dgi-etka-btn'; b.onclick = () => feuille('');
      document.body.appendChild(b);
    }
  }, 2000);
})();
