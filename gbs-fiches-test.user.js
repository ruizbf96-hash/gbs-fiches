// ==UserScript==
// @name         Fiches GBS auto TEST
// @namespace    gea-garantie
// @version      3.16
// @description  Fiches pédagogiques GBS (DG IDEAL) applicables au véhicule : bouton DGI dans ElsaPro et bouton « Chercher la DG IDEAL » du site Team Garantie (Kulanz / CCR).
// @match        https://grp.volkswagenag.com/elsapro/*
// @match        https://www.gbs-garantie.fr/*
// @match        http://www.gbs-garantie.fr/*
// @match        https://www.outils-gbs.fr/*
// @match        https://grp.global.volkswagenag.com/gui/*
// @match        https://ruizbf96-hash.github.io/Kulanz_Autho/*
// @match        https://ruizbf96-hash.github.io/kulanz_autho/*
// @updateURL    https://ruizbf96-hash.github.io/gbs-fiches/gbs-fiches-test.user.js
// @downloadURL  https://ruizbf96-hash.github.io/gbs-fiches/gbs-fiches-test.user.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      ruizbf96-hash.github.io
// @connect      www.gbs-garantie.fr
// @require      https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js
// @require      https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const GBS_URL = 'https://www.gbs-garantie.fr/worksheets';
  const GRP_URL = 'https://grp.global.volkswagenag.com/gui/eu-west-1/';
  // page « Portail GBS » du portail GRP (bouton « Open »)
  const GRP_GBS_URL = 'https://grp.global.volkswagenag.com/gui/eu-west-1/application/838';
  // Avec des @grant, le script tourne dans un bac à sable : le jQuery de la page n'est visible que via unsafeWindow
  const PAGE = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ---------- Partie 1 : ElsaPro ----------
  // En-tête type : "(00000, TMBXXXXXXXX000000, KAROQ AMB TS110/1,5A7A, 2023, NU73MD, DXDB, VHQ, NOM PRENOM)"
  // Lit la valeur du champ qui suit un libellé (bloc "Données véhicule" : N° châssis, Modèle, LRM, LBV)
  function champApres(re, doc) {
    const els = doc.querySelectorAll('td, th, label, span, div');
    for (const el of els) {
      if (el.children.length > 2) continue;
      if (!re.test((el.textContent || '').trim())) continue;
      let n = el;
      for (let k = 0; k < 4 && n; k++) {
        n = n.nextElementSibling || (n.parentElement && n.parentElement.nextElementSibling);
        if (!n) break;
        const inp = n.matches('input, textarea') ? n : n.querySelector('input, textarea');
        if (inp && inp.value.trim()) return inp.value.trim();
        if (!inp && n.textContent.trim()) return n.textContent.trim();
      }
    }
    return '';
  }

  function lireVehiculeDoc(doc) {
    const txt = doc.body ? doc.body.innerText : '';
    const m = txt.match(/\(\s*\d+\s*,\s*([A-HJ-NPR-Z0-9]{17})\s*,([^)]*)\)/);
    let vin = '', champs = [], moteur = '', boite = '', typeCode = '', libelle = '';
    if (m) {
      vin = m[1];
      champs = m[2].split(',').map(s => s.trim());
      // le libellé peut contenir des virgules (« Golf 1,0 Life ») : il va jusqu'à l'année,
      // et le code type (ex. CD13CM) suit l'année
      const iAn = champs.findIndex(c => /^(19|20)\d{2}$/.test(c));
      if (iAn > 0) {
        libelle = champs.slice(0, iAn).join(',');
        if (/^[A-Z0-9]{4,7}$/.test(champs[iAn + 1] || '') && /\d/.test(champs[iAn + 1])) typeCode = champs[iAn + 1];
      }
      // moteur = 4 lettres, boîte = 3 lettres/chiffres, juste après
      for (let i = 0; i < champs.length; i++) {
        if (/^[A-Z]{4}$/.test(champs[i])) {
          moteur = champs[i];
          if (champs[i + 1] && /^[A-Z0-9]{3}$/.test(champs[i + 1])) boite = champs[i + 1];
          break;
        }
      }
    } else {
      // Plan B : bloc "Données véhicule"
      vin = (champApres(/^N°\s*ch[aâ]ssis\s*:?$/i, doc).match(/[A-HJ-NPR-Z0-9]{17}/) || [''])[0];
      if (!vin) return null;
      champs = [champApres(/^Mod[eè]le\s*:?$/i, doc)];
      typeCode = (champApres(/^(Code\s*(type|mod[eè]le)|Type)\s*:?$/i, doc).match(/^[A-Z0-9]{4,7}\b/) || [''])[0];
      moteur = champApres(/^LRM\s*:?$/i, doc);
      boite = champApres(/^LBV\s*:?$/i, doc);
    }
    const wmi = vin.slice(0, 3);
    let marques;
    if (wmi === 'TMB') marques = ['SKODA'];
    else if (wmi === 'VSS') marques = ['SEAT', 'CUPRA'];
    else if (['WAU', 'WUA', 'TRU', 'WA1'].includes(wmi)) marques = ['AUDI'];
    else if (['WV1', 'WV2'].includes(wmi)) marques = ['VU', 'VW'];
    else marques = ['VW'];
    // code modèle GBS = 2 premiers caractères du code type (CD13CM → CD, E2…, AX…) ;
    // à défaut, caractères 7-8 du VIN
    return { vin, marques, modele: (typeCode || vin.slice(6, 8)).slice(0, 2), modeleVin: vin.slice(6, 8), moteur, boite,
      libelle: libelle || champs[0] || '' };
  }

  // Parcourt la page et tous ses cadres (même domaine)
  function tousLesDocs(win, out = []) {
    try { out.push(win.document); } catch (e) { return out; }
    for (let i = 0; i < win.frames.length; i++) tousLesDocs(win.frames[i], out);
    return out;
  }
  function lireVehicule() {
    for (const d of tousLesDocs(window)) {
      try { const v = lireVehiculeDoc(d); if (v) return v; } catch (e) { /* cadre illisible */ }
    }
    return null;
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
      <input id="gbs-auto-input" placeholder="ex. 9450, clignotant, 2074137/11, 0P2121014M"
        style="width:100%;box-sizing:border-box;padding:7px;font-size:14px;border:1px solid #aaa;border-radius:5px">
      <div style="display:flex;gap:6px;margin-top:8px">
        <button id="gbs-auto-go" style="flex:1;padding:7px;background:#f39200;color:#fff;border:none;border-radius:5px;font-weight:bold;cursor:pointer">Chercher</button>
        <button id="gbs-auto-x" style="padding:7px 10px;border:1px solid #aaa;background:#fff;border-radius:5px;cursor:pointer">✕</button>
      </div>`;
    box.querySelector('#gbs-auto-veh').textContent =
      `${veh.libelle} – ${veh.modele} / ${veh.moteur} / ${veh.boite}`;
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

  // Ouvre GBS dans un onglet (ancien fonctionnement, utilisé en secours)
  function ouvrirGBS(p) {
    // gardé de côté au cas où GBS passe d'abord par la connexion GRP (l'adresse est alors perdue)
    GM_setValue('gbsRequete', { params: p.toString(), ts: Date.now() });
    console.info('[DGI] recherche mise en attente, ouverture de GBS');
    // onglet nommé : les recherches suivantes réutilisent l'onglet GBS déjà ouvert
    const w = window.open(`${GBS_URL}#gbs=${encodeURIComponent(p.toString())}`, 'gbsFiches');
    if (w) { try { w.focus(); } catch (e) { /* ignoré */ } }
    if (!w) alert('Le navigateur a bloqué l\'ouverture de GBS : autorisez les pop-ups pour ce site (icône à droite de la barre d\'adresse).');
  }

  // ---------- Recherche sans quitter ElsaPro ----------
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
      afficherOuPdf(q, lignes, q2 => chercherSurPlace(q2, secours), secours);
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

  function boutonElsa() {
    if (document.getElementById('gbs-auto-btn')) return;
    const v = lireVehicule();
    if (!v) return;
    const b = document.createElement('button');
    b.id = 'gbs-auto-btn';
    b.innerHTML = `DGI${TEST ? ' TEST' : ''} <span style="font-weight:normal;font-size:10px;opacity:.85">v${VERSION}</span>`;
    b.title = `${v.marques[0]} · modèle ${v.modele} · moteur ${v.moteur} · boîte ${v.boite}`;
    Object.assign(b.style, {
      position: 'fixed', bottom: '20px', right: '20px', zIndex: 2147483647, padding: '10px 16px',
      background: TEST ? '#6a1b9a' : '#d0021b', color: '#fff', border: 'none', borderRadius: '6px',
      font: 'bold 13px Arial', cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,.3)'
    });
    b.onclick = () => ouvrirSaisie(v);
    document.body.appendChild(b);
    confirmerMaj();
    verifierMaj();
  }

  // ---------- Mises à jour ----------
  const VERSION = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '?';
  // Version TEST (script « … TEST » installé à part, sur les postes de test) : bouton violet « DGI TEST »,
  // mises à jour depuis le fichier de test, et la version normale se met en pause sur ce poste.
  const TEST = /\bTEST\b/.test((typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.name) || '');
  const SCRIPT_URL = TEST ? 'https://ruizbf96-hash.github.io/gbs-fiches/gbs-fiches-test.user.js'
    : 'https://ruizbf96-hash.github.io/gbs-fiches/gbs-fiches-auto.user.js';
  const plusRecente = (a, b) => { // a > b ?
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    }
    return false;
  };
  function verifierMaj() {
    const cache = GM_getValue('gbsMaj', null);
    // au plus une vérification toutes les 5 minutes (on garde la dernière réponse entre-temps)
    if (cache && Date.now() - cache.ts < 5 * 60 * 1000) { signalerMaj(cache.v); return; }
    if (typeof GM_xmlhttpRequest === 'undefined') return;
    GM_xmlhttpRequest({
      method: 'GET', url: `${SCRIPT_URL}?t=${Date.now()}`, timeout: 10000,
      headers: { 'Cache-Control': 'no-cache' },
      onload: r => {
        const m = (r.responseText || '').match(/@version\s+(\S+)/);
        if (!m) return;
        GM_setValue('gbsMaj', { v: m[1], ts: Date.now() });
        signalerMaj(m[1]);
      }
    });
  }
  // Après « Mettre à jour » : la nouvelle version ne s'applique qu'après un rafraîchissement de la page
  function popupF5(auto) {
    document.getElementById('gbs-auto-f5')?.remove();
    const d = document.createElement('div');
    d.id = 'gbs-auto-f5';
    Object.assign(d.style, {
      position: 'fixed', bottom: '70px', right: '20px', width: '300px', zIndex: 2147483647, background: '#fff',
      border: '3px solid #d0021b', borderRadius: '10px', padding: '12px', font: '13px Arial',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)'
    });
    d.innerHTML = auto
      ? `<div style="font-weight:bold;font-size:14px;margin-bottom:4px">Mise à jour</div>
        <div style="margin-bottom:10px">La page se rafraîchit dans <b id="gbs-auto-f5-n">5</b> s pour activer la nouvelle version.</div>`
      : `<div style="font-weight:bold;font-size:14px;margin-bottom:4px">Dernière étape</div>
        <div style="margin-bottom:10px">Cliquez sur <b>« Mettre à jour »</b> dans l'onglet Tampermonkey, puis revenez ici :
        la page se rafraîchira toute seule.</div>`;
    let compte = null;
    if (auto) {
      let n = 5;
      compte = setInterval(() => {
        n--;
        const el = document.getElementById('gbs-auto-f5-n');
        if (el) el.textContent = n;
        if (n <= 0) { clearInterval(compte); location.reload(); }
      }, 1000);
    }
    const b = document.createElement('button');
    b.textContent = auto ? 'Maintenant' : 'Rafraîchir la page (F5)';
    Object.assign(b.style, { padding: '7px 12px', background: '#d0021b', color: '#fff', border: 'none',
      borderRadius: '5px', fontWeight: 'bold', cursor: 'pointer', marginRight: '6px' });
    b.onclick = () => location.reload();
    const x = document.createElement('button');
    x.textContent = auto ? 'Annuler' : 'Fermer';
    Object.assign(x.style, { padding: '7px 12px', background: '#fff', border: '1px solid #aaa', borderRadius: '5px', cursor: 'pointer' });
    x.onclick = () => { if (compte) clearInterval(compte); d.remove(); };
    d.append(b, x);
    document.body.appendChild(d);
  }
  // Une fois la page rafraîchie avec la nouvelle version : confirmation
  function confirmerMaj() {
    const avant = GM_getValue('gbsVersionVue', '');
    GM_setValue('gbsVersionVue', VERSION);
    if (!avant || !plusRecente(VERSION, avant)) return;
    const d = document.createElement('div');
    Object.assign(d.style, {
      position: 'fixed', bottom: '70px', right: '20px', zIndex: 2147483647, background: '#eef8ee',
      border: '3px solid #2e8b3a', borderRadius: '10px', padding: '10px 14px', font: 'bold 13px Arial',
      boxShadow: '0 6px 24px rgba(0,0,0,.25)'
    });
    d.textContent = `✓ DGI mis à jour en version ${VERSION}`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 6000);
  }

  function signalerMaj(enLigne) {
    if (!plusRecente(enLigne, VERSION)) return;
    const b = document.getElementById('gbs-auto-btn');
    if (b && !b.dataset.maj) {
      b.dataset.maj = '1';
      b.innerHTML += ' <span title="Mise à jour disponible">⬆</span>';
      b.style.outline = '3px solid #ffd400';
    }
    // pop-up, sauf si « Plus tard » il y a moins de 4 h
    if (Date.now() - GM_getValue('gbsMajPlusTard', 0) < 4 * 60 * 60 * 1000) return;
    if (document.getElementById('gbs-auto-maj')) return;
    const d = document.createElement('div');
    d.id = 'gbs-auto-maj';
    Object.assign(d.style, {
      position: 'fixed', bottom: '70px', right: '20px', width: '300px', zIndex: 2147483647, background: '#fff',
      border: '3px solid #d0021b', borderRadius: '10px', padding: '12px', font: '13px Arial',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)'
    });
    d.innerHTML = `<div style="font-weight:bold;font-size:14px;margin-bottom:4px">Mise à jour DGI disponible</div>
      <div style="margin-bottom:10px">Nouvelle version <b>${enLigne}</b> (vous avez la ${VERSION}).<br>
      Cliquez sur « Mettre à jour », puis sur <b>« Mettre à jour »</b> dans l'onglet Tampermonkey : la page se rafraîchira toute seule.</div>`;
    const ok = document.createElement('button');
    ok.textContent = 'Mettre à jour';
    Object.assign(ok.style, { padding: '7px 12px', background: '#d0021b', color: '#fff', border: 'none',
      borderRadius: '5px', fontWeight: 'bold', cursor: 'pointer', marginRight: '6px' });
    ok.onclick = () => {
      // « ?v=… » : évite de recevoir une ancienne copie du script gardée en cache
      window.open(`${SCRIPT_URL}?v=${encodeURIComponent(enLigne)}-${Date.now()}`, '_blank');
      d.remove();
      popupF5();
      // au retour sur l'onglet ElsaPro (après l'installation dans Tampermonkey) : rafraîchissement automatique
      const retour = () => { if (document.visibilityState === 'visible') { popupF5(true); document.removeEventListener('visibilitychange', retour); } };
      document.addEventListener('visibilitychange', retour);
    };
    const tard = document.createElement('button');
    tard.textContent = 'Plus tard';
    Object.assign(tard.style, { padding: '7px 12px', background: '#fff', border: '1px solid #aaa',
      borderRadius: '5px', cursor: 'pointer' });
    tard.onclick = () => { GM_setValue('gbsMajPlusTard', Date.now()); d.remove(); };
    d.append(ok, tard);
    document.body.appendChild(d);
  }

  // ---------- Partie 2 : GBS ----------
  // Nom : MARQUE-DOMMAGE-MODELE-MOTEUR-AVARIE-REPARATION-EMPLACEMENT-TPI-BOITE[-suffixe]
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

  function chercherGBS(q) {
    const $ = PAGE.jQuery;
    const tbl = $ && $('table.dataTable');
    if (!tbl || !tbl.length || !$.fn.dataTable.isDataTable(tbl[0])) return false;
    const dt = tbl.DataTable();
    const lignes = JSON.parse(JSON.stringify(dt.rows().data().toArray())).map(x => Array.isArray(x) ? x : Object.values(x));
    if (lignes.length) GM_setValue('gbsLignes', { ts: Date.now(), lignes }); // pour les recherches depuis ElsaPro
    afficherOuPdf(q, lignes, q2 => chercherGBS(q2));
    // filtre aussi le tableau du site sur marque + code
    dt.search(q.code ? `${q.marques[0]}-${q.code}-` : `${q.marques[0]}-`).draw();
    return true;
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
        // page HTML au lieu du PDF (403 « déconnecté », renvoi vers la connexion GRP…) = GBS pas connecté
        const ailleurs = r.finalUrl && !/gbs-garantie\.fr/i.test(r.finalUrl);
        if (r.status === 401 || r.status === 403 || ailleurs || (debut.indexOf('%PDF') < 0 && /<(!doctype|html|head|body)|déconnecté|deconnecte/i.test(debut))) return ko('deconnecte');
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
  async function afficherOuPdf(q, lignes, relance, secours) {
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
    if (arret === 'deconnecte' && secours) {
      // GBS pas connecté : connexion automatique dans l'onglet GBS (via GRP), la recherche y reprend toute seule
      messagePanneau(`<b>Fiches GBS</b><div style="margin-top:6px">GBS n'est pas connecté : connexion automatique en cours
        dans l'onglet GBS… La recherche dans les PDF reprendra <b>toute seule</b> une fois connecté.</div>`);
      secours();
      return;
    }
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
        <b style="font-size:15px">Fiches GBS – ${esc(q.marques.join('/'))} ${esc(q.code || '« ' + q.texte + ' »')} (${res.length})</b>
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

  // Étape automatique de connexion : au plus une fois toutes les 2 minutes (évite les boucles)
  function etapeAuto(cle) {
    const r = requeteEnAttente() ? GM_getValue('gbsRequete', null) : pdfEnAttente();
    const id = r ? r.ts : 0;
    if (GM_getValue(cle, -1) === id) return false; // déjà tenté pour cette recherche / ce PDF
    GM_setValue(cle, id);
    return true;
  }
  // Suit un lien dans le même onglet (un clic simulé vers un nouvel onglet serait bloqué par le navigateur)
  function suivre(el) {
    // composant : le vrai bouton est à l'intérieur (shadow DOM)
    for (let k = 0; k < 3 && el.shadowRoot; k++) {
      const dedans = el.shadowRoot.querySelector('button, a[href], [role="button"], [role="link"], input[type="button"]');
      if (!dedans) break;
      el = dedans;
    }
    const a = el.closest ? el.closest('a') : null;
    const brut = (a && a.getAttribute('href')) || '';
    const href = (a && a.href) || '';
    // vrai lien vers une autre page : on le suit ; sinon (bouton, « # », javascript:) on clique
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
  // Trouve la tuile / le lien GBS du portail GRP
  function trouverTuileGBS() {
    const tous = tousElements();
    const lien = tous.find(e => e.tagName === 'A' && /outils-gbs\.fr|gbs-garantie\.fr/i.test(e.href || ''));
    if (lien) return lien;
    // sur le portail GRP la tuile s'appelle « Portail GBS »
    const re = /^\s*(Portail\s+GBS|GBS|Group Business Service|GBS\s*-\s*.{0,30})\s*$/i;
    const cible = tous.find(e => ['title', 'aria-label', 'alt', 'data-title', 'data-name'].some(a => re.test(e.getAttribute(a) || '')))
      || tous.filter(e => re.test(e.textContent || '') && !e.querySelector('*:not(span):not(b):not(strong):not(i)'))[0];
    if (!cible) return null;
    // remonte jusqu'à l'élément cliquable (y compris à travers les composants)
    let n = cible;
    for (let k = 0; k < 8 && n; k++) {
      if (n.matches && n.matches('a, button, [role="button"], [role="link"], [onclick], [tabindex]')) return n;
      n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
    }
    return cible;
  }
  // Bouton « Open » de la page Portail GBS : bouton classique ou composant du portail
  function trouverOpen() {
    const re = /^\s*(Open|Ouvrir)\s*$/i;
    const tous = tousElements();
    const classique = tous.find(e => e.matches('a, button, [role="button"], input[type="button"], input[type="submit"]')
      && (re.test(e.textContent || '') || re.test(e.value || '') || re.test(e.getAttribute('aria-label') || '')));
    if (classique) return classique;
    // élément « feuille » dont le texte est « Open » (le clic remonte ensuite jusqu'au composant)
    const feuille = tous.find(e => re.test(e.textContent || '') && ![...e.children].some(c => re.test(c.textContent || '')));
    if (feuille) return feuille;
    // texte « Open » placé dans un composant (slot) : on prend le composant lui-même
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
      // titre situé au-dessus du bouton « Open », dans la même colonne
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

  // Extrait du portail autour de « GBS », pour diagnostic
  function diagnosticGBS() {
    const morceaux = tousElements().filter(e => /GBS/i.test(e.getAttribute('href') || '')
        || (/GBS|^\s*Open\s*$/.test(e.textContent || '') && e.children.length < 4))
      .slice(0, 10).map(e => e.outerHTML.slice(0, 500));
    return 'DGI ' + VERSION + ' – ' + location.href + '\n' + (morceaux.join('\n---\n') || 'aucun élément contenant GBS');
  }
  function bandeauAuto(id, html) {
    if (document.getElementById(id)) return;
    const d = document.createElement('div');
    d.id = id;
    Object.assign(d.style, {
      position: 'fixed', bottom: '20px', right: '20px', zIndex: 2147483647, background: '#fff',
      border: '3px solid #d0021b', borderRadius: '10px', padding: '10px 14px', font: '14px Arial',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)', maxWidth: '380px'
    });
    d.innerHTML = html;
    document.body.appendChild(d);
  }

  // PDF demandé depuis ElsaPro, à ouvrir une fois connecté à GBS (15 min)
  function ouvrirPdfEnAttente() {
    const f = GM_getValue('gbsPdf', null);
    // seulement si GBS l'a refusé (page « déconnecté ») : sinon le PDF s'est déjà ouvert normalement
    if (!f || !f.refuse || Date.now() - f.ts > 15 * 60 * 1000) return false;
    ['gbsPdf', 'gbsRequete', 'gbsAutoGrp', 'gbsAutoGbs', 'gbsAutoOpen', 'gbsAutoGar'].forEach(k => GM_deleteValue(k));
    location.href = f.url;
    return true;
  }

  function pdfEnAttente() {
    const f = GM_getValue('gbsPdf', null);
    return f && Date.now() - f.ts < 15 * 60 * 1000 ? f : null;
  }
  // Une connexion automatique est utile s'il y a une recherche ou un PDF en attente
  function attenteConnexion() { return requeteEnAttente() || pdfEnAttente(); }

  function requeteEnAttente() {
    const r = GM_getValue('gbsRequete', null);
    return r && Date.now() - r.ts < 15 * 60 * 1000 ? r.params : null; // valable 15 min
  }

  // Indicateur de diagnostic (bas à gauche) : ce que le script voit sur cette page
  function indicateur() {
    try {
      const r = GM_getValue('gbsRequete', null);
      const age = r ? Math.round((Date.now() - r.ts) / 1000) : null;
      const fait = ['gbsAutoGrp', 'gbsAutoGbs', 'gbsAutoOpen', 'gbsAutoGar']
        .filter(k => r && GM_getValue(k, -1) === r.ts).map(k => k.replace('gbsAuto', '')).join(',') || '-';
      const txt = `DGI v${VERSION} · recherche en attente : ${r ? (age < 900 ? 'oui (' + age + ' s)' : 'expirée (' + age + ' s)') : 'non'} · étapes faites : ${fait} · ${location.pathname}`;
      console.info('[DGI]', txt);
      if (document.getElementById('gbs-auto-diag')) return;
      const d = document.createElement('div');
      d.id = 'gbs-auto-diag';
      Object.assign(d.style, {
        position: 'fixed', bottom: '6px', left: '6px', zIndex: 2147483647, background: 'rgba(60,60,60,.85)',
        color: '#fff', font: '11px Arial', padding: '3px 8px', borderRadius: '4px', pointerEvents: 'none'
      });
      d.textContent = txt;
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 30000);
    } catch (e) { console.warn('[DGI] indicateur', e); }
  }

  function lireRequete() {
    const h = decodeURIComponent(location.hash || '');
    const m = h.match(/#gbs=(.*)$/);
    const brut = m ? m[1] : requeteEnAttente();
    if (!brut) return null;
    const p = new URLSearchParams(brut);
    return {
      marques: (p.get('m') || 'VW').split(','), code: (p.get('c') || '').toUpperCase(),
      texte: p.get('t') || '', mots: norm(p.get('t') || '').split(/\s+/).filter(Boolean),
      modele: p.get('mo') || '', modeleVin: p.get('mv') || '', moteur: p.get('e') || '', boite: p.get('b') || '', libelle: p.get('l') || ''
    };
  }

  function bandeauConnexion() {
    if (document.getElementById('gbs-auto-connexion')) return;
    const d = document.createElement('div');
    d.id = 'gbs-auto-connexion';
    Object.assign(d.style, {
      position: 'fixed', top: '20px', right: '20px', width: '420px', zIndex: 2147483647, background: '#fff',
      border: '3px solid #d0021b', borderRadius: '10px', padding: '14px', font: '14px Arial',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)'
    });
    d.innerHTML = `
      <div style="font-weight:bold;font-size:15px;margin-bottom:6px">Fiches GBS : connexion à GBS nécessaire</div>
      <div>Vous n'êtes pas encore connecté à GBS dans ce navigateur.</div>
      <ol style="margin:8px 0 4px;padding-left:20px;line-height:1.6">
        <li>Allez sur l'onglet du <b>portail GRP</b>.</li>
        <li>Ouvrez <b>GBS</b> depuis GRP, puis <b>« La Garantie »</b>.</li>
        <li>Les fiches de votre recherche s'afficheront <b>toutes seules</b> (pendant 10 minutes).</li>
      </ol>
      <div style="color:#777;font-size:12px;margin-bottom:10px">Ensuite, vous restez connecté : les recherches suivantes s'ouvriront directement.</div>`;
    const b = document.createElement('button');
    b.textContent = 'Ouvrir le portail GRP';
    Object.assign(b.style, { padding: '8px 14px', background: '#d0021b', color: '#fff', border: 'none',
      borderRadius: '5px', fontWeight: 'bold', cursor: 'pointer' });
    b.onclick = () => window.open(GRP_URL, '_blank');
    d.appendChild(b);
    document.body.appendChild(d);
  }

  function bandeauReprendre() {
    if (document.getElementById('gbs-auto-reprendre')) return;
    const d = document.createElement('div');
    d.id = 'gbs-auto-reprendre';
    Object.assign(d.style, {
      position: 'fixed', bottom: '20px', right: '20px', zIndex: 2147483647, background: '#fff',
      border: '3px solid #d0021b', borderRadius: '10px', padding: '10px 14px', font: '14px Arial',
      boxShadow: '0 6px 24px rgba(0,0,0,.35)', display: 'flex', gap: '10px', alignItems: 'center'
    });
    d.innerHTML = '<span><b>Fiches GBS :</b> une recherche est en attente.</span>';
    const b = document.createElement('button');
    b.textContent = 'Afficher les fiches';
    Object.assign(b.style, { padding: '7px 12px', background: '#d0021b', color: '#fff', border: 'none',
      borderRadius: '5px', fontWeight: 'bold', cursor: 'pointer' });
    b.onclick = () => { location.href = GBS_URL; };
    const x = document.createElement('span');
    x.textContent = '✕'; x.style.cursor = 'pointer';
    x.onclick = () => d.remove();
    d.append(b, x);
    document.body.appendChild(d);
  }

  // ---------- Démarrage ----------
  if (TEST) {
    document.documentElement.setAttribute('data-dgi-test', VERSION);
    demarrer();
  } else {
    // si la version TEST est installée et active sur ce poste, la version normale ne fait rien
    setTimeout(() => {
      if (document.documentElement.hasAttribute('data-dgi-test')) { console.info('[DGI] version TEST active : version normale en pause'); return; }
      demarrer();
    }, 600);
  }

  function demarrer() {
  if (location.host.includes('gbs-garantie.fr')) {
    indicateur();
    // Après la connexion GRP, GBS peut revenir sur une autre page : on propose d'aller aux fiches (sans forcer)
    if (!/^\/worksheets\/?$/.test(location.pathname)) {
      if (/\.pdf$/i.test(location.pathname) || !attenteConnexion()) return;
      // Pas connecté à GBS (page 403 « Vous êtes déconnecté ») : surtout ne pas renvoyer vers les fiches,
      // sinon GBS renvoie ici et la page tourne en boucle. On aide à se connecter via GRP.
      const texte = (document.body && document.body.innerText) || '';
      if (/^\/403/.test(location.pathname) || /d[ée]connect[ée]|pas connect[ée]/i.test(texte)) {
        const pdf = GM_getValue('gbsPdf', null);
        if (pdf && !pdf.refuse) GM_setValue('gbsPdf', Object.assign(pdf, { refuse: true }));
        // Pas connecté : seule une ouverture de GBS depuis le portail GRP connecte.
        // On y va tout seul (une fois / 2 min) ; GRP -> GBS -> La Garantie -> fiches se font ensuite automatiquement.
        if (etapeAuto('gbsAutoGrp')) {
          bandeauAuto('gbs-auto-etape', '<b>Fiches GBS :</b> connexion automatique via le portail GRP…');
          location.href = GRP_GBS_URL;
        } else {
          bandeauConnexion();
        }
        return;
      }
      // Page d'accueil après connexion (gbs-garantie.fr/home) : on va directement aux fiches
      // anti-boucle : au plus une fois toutes les 30 s, sinon simple bouton
      if (/^\/home\/?$/.test(location.pathname) && ouvrirPdfEnAttente()) return;
      if (!requeteEnAttente()) return;
      if (/^\/home\/?$/.test(location.pathname) && Date.now() - GM_getValue('gbsHome', 0) > 30 * 1000) {
        GM_setValue('gbsHome', Date.now());
        location.href = GBS_URL;
        return;
      }
      // Autre page : on ne force rien, bouton pour reprendre
      bandeauReprendre();
      return;
    }
    if (ouvrirPdfEnAttente()) return;
    const lancer = () => {
      const q = lireRequete();
      if (!q || (!q.code && !q.mots.length)) return;
      let essais = 0;
      const t = setInterval(() => {
        if (chercherGBS(q)) { clearInterval(t); ['gbsRequete', 'gbsAutoGrp', 'gbsAutoGbs', 'gbsAutoOpen', 'gbsAutoGar'].forEach(k => GM_deleteValue(k)); }
        else if (++essais > 40) clearInterval(t);
      }, 500);
    };
    lancer();
    window.addEventListener('hashchange', lancer);
    // mémorise la liste des fiches (et l'adresse de ses données) pour les recherches depuis ElsaPro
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
  } else if (location.host === 'grp.global.volkswagenag.com') {
    // Portail GRP : si une recherche DGI attend, on va sur « Portail GBS » et on clique sur « Open ».
    // Le portail change de page sans se recharger : on surveille la page en continu (40 s max).
    indicateur();
    if (!attenteConnexion()) return;
    bandeauAuto('gbs-auto-grp', '<b>Fiches GBS :</b> ouverture automatique de GBS…');
    const texteBandeau = h => { const d = document.getElementById('gbs-auto-grp'); if (d) d.innerHTML = h; };
    let n = 0, stable = 0, menuClique = 0;
    const t = setInterval(() => {
      n++;
      const open = trouverOpen();
      // on ne se fie pas à l'adresse : le portail affiche parfois une autre application
      // (la première de la liste) avant « Portail GBS ». On exige le titre « Portail GBS ».
      const surPageGBS = !!open && titrePortailGBS(open);
      stable = surPageGBS ? stable + 1 : 0;
      if (!surPageGBS && open && n >= 3 && n - menuClique >= 4 && menuClique < 30) {
        // une autre application est affichée : on clique sur « Portail GBS » dans le menu de gauche
        const m = menuPortailGBS();
        if (m) { menuClique = n; m.scrollIntoView({ block: 'center' }); suivre(m); }
      }
      if (stable >= 2) {
        // bouton « Open » (ou « Ouvrir ») de la page Portail GBS, page stable depuis 1 s
        {
          open.style.outline = '4px solid #d0021b'; open.style.outlineOffset = '3px';
          if (etapeAuto('gbsAutoOpen')) {
            texteBandeau('<b>Fiches GBS :</b> ouverture de GBS…');
            setTimeout(() => suivre(open), 400);
            // si rien ne s'est passé (fenêtre bloquée par le navigateur), on demande un seul clic
            setTimeout(() => texteBandeau('<b>Fiches GBS :</b> si GBS ne s\'est pas ouvert, cliquez sur <b>« Open »</b> (entouré en rouge) : les fiches s\'afficheront toutes seules.'), 4000);
          } else {
            texteBandeau('<b>Fiches GBS :</b> cliquez sur <b>« Open »</b> (entouré en rouge) : les fiches s\'afficheront toutes seules.');
          }
          clearInterval(t);
        }
      } else if (!open && n === 2 && etapeAuto('gbsAutoGbs')) {
        // autre page du portail (accueil…) : on va directement sur « Portail GBS »
        location.href = GRP_GBS_URL;
      }
      if (n > 40) {
        clearInterval(t);
        const d = document.getElementById('gbs-auto-grp');
        if (!d) return;
        d.innerHTML = '<b>Fiches GBS :</b> ouvrez <b>Portail GBS</b> puis <b>« Open »</b> : les fiches s\'afficheront toutes seules.<br>';
        const bt = document.createElement('button');
        bt.textContent = 'Copier le diagnostic';
        Object.assign(bt.style, { marginTop: '6px', padding: '4px 10px', cursor: 'pointer' });
        bt.onclick = () => navigator.clipboard.writeText(diagnosticGBS()).then(() => bt.textContent = 'Copié ✓');
        d.appendChild(bt);
      }
    }, 1000);
  } else if (location.host.includes('outils-gbs.fr')) {
    // Page d'entrée GBS : si une recherche attend, on ouvre « La Garantie » tout seul
    indicateur();
    if (!attenteConnexion()) return;
    bandeauAuto('gbs-auto-prehome', '<b>Fiches GBS :</b> ouverture automatique de « La Garantie »…');
    let n = 0;
    const t = setInterval(() => {
      const tous = [...document.querySelectorAll('a, [role="link"], [role="button"], button')];
      const lien = tous.find(a => /gbs-garantie\.fr/i.test(a.href || ''))
        || tous.find(a => /garantie/i.test(a.textContent || '') && (a.textContent || '').length < 60);
      if (lien) {
        clearInterval(t);
        lien.style.outline = '4px solid #d0021b'; lien.style.outlineOffset = '3px';
        if (etapeAuto('gbsAutoGar')) setTimeout(() => suivre(lien), 500);
        else document.getElementById('gbs-auto-prehome').innerHTML =
          '<b>Fiches GBS :</b> cliquez sur <b>« La Garantie »</b> (entouré en rouge) pour continuer.';
      } else if (++n > 15) {
        clearInterval(t);
        document.getElementById('gbs-auto-prehome').innerHTML =
          '<b>Fiches GBS :</b> cliquez sur <b>« La Garantie »</b> pour continuer.';
      }
    }, 1000);
  } else if (location.host === 'ruizbf96-hash.github.io') {
    // Site Team Garantie (Kulanz / CCR) : son bouton « Chercher la fiche DGI » fait exactement
    // comme le bouton DGI d'ElsaPro (recherche sur place, sinon GBS avec connexion automatique via GRP).
    // Le site envoie l'évènement « dgi-chercher » avec la recherche (texte JSON) ; il voit le script par data-dgi.
    document.documentElement.setAttribute('data-dgi', VERSION);
    document.addEventListener('dgi-chercher', e => {
      let d = {};
      try { d = JSON.parse(e.detail || '{}'); } catch (err) { return; }
      const marques = String(d.m || 'VW').split(',').filter(Boolean);
      const code = String(d.c || '').toUpperCase(), texte = code ? '' : String(d.t || '');
      if (!code && !texte) return;
      const p = new URLSearchParams({ m: marques.join(','), mo: d.mo || '', mv: d.mv || '', e: d.e || '', b: d.b || '', l: d.l || '' });
      if (code) p.set('c', code); else p.set('t', texte);
      const q = { marques, code, texte, mots: code ? [] : norm(texte).split(/\s+/).filter(Boolean),
        modele: d.mo || '', modeleVin: d.mv || '', moteur: d.e || '', boite: d.b || '', libelle: d.l || '' };
      chercherSurPlace(q, () => ouvrirGBS(p));
    });
    confirmerMaj();
    verifierMaj();
  } else {
    // ElsaPro recharge souvent son contenu : on revérifie régulièrement
    setInterval(boutonElsa, 1500);
  }
  }
})();
