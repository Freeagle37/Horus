/* Horus — comptes personnels et agent de sécurité.
 *
 * Chaque utilisateur a son compte sur l'appareil, protégé par un mot de passe.
 * Toutes ses données Horus (clés localStorage « horus:… ») sont chiffrées :
 *  - une clé de données aléatoire (AES-GCM 256 bits) chiffre le coffre du compte ;
 *  - cette clé est elle-même chiffrée par le mot de passe (PBKDF2-SHA256, 600 000 itérations)
 *    et par une clé de secours (à noter par l'utilisateur, pour un mot de passe oublié).
 * Rien n'est envoyé sur Internet. Le mot de passe n'est jamais enregistré.
 *
 * Ce script se charge AVANT les autres modules : app.js, patrimoine.js, scanneur.js… sont
 * déclarés dans index.html en <script type="text/plain" data-horus-module> et ne sont lancés
 * qu'après la connexion, une fois le coffre déchiffré.
 *
 * L'agent de sécurité : contrôle de la robustesse du mot de passe, blocage progressif après
 * des échecs, alerte des tentatives échouées, verrouillage automatique après inactivité,
 * journal de sécurité, bilan et recommandations (page #compte).
 */
(function () {
  'use strict';

  const PREFIX = 'horus:';             // données de l'appli (chiffrées dans le coffre)
  const SEC = 'horusSec:';             // données du système de comptes (jamais en clair sensibles)
  const ITER = 600000;                 // PBKDF2-SHA256, recommandation OWASP 2023
  const ITER_SECOURS = 100000;         // la clé de secours est aléatoire (160 bits), moins d'itérations suffisent
  const ESSAIS_AVANT_BLOCAGE = 5;
  const BLOCAGE_BASE_S = 30;           // 30 s, puis 1, 2, 4 min… (double à chaque nouvel échec)
  const BLOCAGE_MAX_S = 3600;
  const MDP_MIN = 12;
  const enc = new TextEncoder(), dec = new TextDecoder();

  // ---------------------------------------------------------------------------
  // Stockage brut (méthodes d'origine, avant interception)
  // ---------------------------------------------------------------------------
  const P = Storage.prototype;
  const raw = { get: P.getItem, set: P.setItem, remove: P.removeItem, key: P.key };
  let LS = null;
  try { LS = window.localStorage; raw.set.call(LS, SEC + 'test', '1'); raw.remove.call(LS, SEC + 'test'); } catch (e) { LS = null; }
  const rget = (k) => { try { return JSON.parse(raw.get.call(LS, k)); } catch (e) { return null; } };
  const rset = (k, v) => raw.set.call(LS, k, JSON.stringify(v));
  const rdel = (k) => raw.remove.call(LS, k);
  const allKeys = () => { const out = []; for (let i = 0; i < LS.length; i++) out.push(raw.key.call(LS, i)); return out; };

  // ---------------------------------------------------------------------------
  // Utilitaires
  // ---------------------------------------------------------------------------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const b64 = (buf) => { let s = ''; new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
  const norm = (pw) => String(pw).normalize('NFKC');
  const dateFr = (t) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const dureeFr = (s) => {
    s = Math.ceil(s);
    if (s < 60) return s + ' s';
    const m = Math.ceil(s / 60);
    return m < 60 ? m + ' min' : Math.round(m / 60) + ' h';
  };
  const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans I, O, 0, 1 (confusions)

  // ---------------------------------------------------------------------------
  // Cryptographie (Web Crypto)
  // ---------------------------------------------------------------------------
  async function kek(secret, salt, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  }
  async function wrap(dek, secret, iter, id) {
    const salt = rnd(16), iv = rnd(12);
    const k = await kek(secret, salt, iter);
    const ct = await crypto.subtle.wrapKey('raw', dek, k, { name: 'AES-GCM', iv, additionalData: enc.encode(id) });
    return { salt: b64(salt), iv: b64(iv), ct: b64(ct), iter };
  }
  async function unwrap(w, secret, id) {
    const k = await kek(secret, unb64(w.salt), w.iter);
    return crypto.subtle.unwrapKey('raw', unb64(w.ct), k, { name: 'AES-GCM', iv: unb64(w.iv), additionalData: enc.encode(id) },
      { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }
  async function sealVault(dek, obj, id) {
    const iv = rnd(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, dek, enc.encode(JSON.stringify(obj)));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function openVault(dek, v, id) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(v.iv), additionalData: enc.encode(id) }, dek, unb64(v.ct));
    return JSON.parse(dec.decode(pt));
  }
  function cleSecours() {
    const b = rnd(32); let s = '';
    b.forEach((x) => { s += B32[x & 31]; });
    return s.match(/.{4}/g).join('-'); // 32 caractères = 160 bits
  }
  const normSecours = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').match(/.{1,4}/g)?.join('-') || '';

  // ---------------------------------------------------------------------------
  // Agent de sécurité : robustesse du mot de passe
  // ---------------------------------------------------------------------------
  const COURANTS = ('motdepasse password azerty qwerty soleil bonjour doudou loulou chouchou nicolas camille marseille paris ' +
    'france football iloveyou jetaime amour princesse coucou chocolat admin welcome monkey dragon master sunshine ' +
    'letmein abc123 123456 1234567 12345678 123456789 1234567890 000000 111111 121212 654321 666666 696969 ' +
    'horus patrimoine bourse argent euro banque secret marine thomas lucas julien maxime alexandre antoine ' +
    'motdepass mdp passe azertyuiop qwertyuiop clement doudoune chouette vacances bisous toto tata titi').split(' ');

  function evaluer(pw, nom) {
    pw = norm(pw || '');
    const conseils = [];
    if (!pw) return { score: 0, bits: 0, conseils: [], label: '', ok: false };
    let pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/\d/.test(pw)) pool += 10;
    if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
    const lb = Math.log2(Math.max(pool, 10));
    // Longueur effective : les répétitions (aaaa) et suites (abcd, 1234) comptent peu
    let eff = 0;
    for (let i = 0; i < pw.length; i++) {
      const d = i ? pw.charCodeAt(i) - pw.charCodeAt(i - 1) : 99;
      eff += (d === 0 || d === 1 || d === -1) ? 0.25 : 1;
    }
    let bits = eff * lb;
    // Mots trop courants : remplacés par leur « coût » dans un dictionnaire
    const low = pw.toLowerCase().replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!]/g, 'i').replace(/0/g, 'o').replace(/\$/g, 's');
    let motTrouve = '';
    for (const w of COURANTS) {
      if (w.length >= 4 && low.includes(w)) {
        bits -= w.length * lb - 12;
        if (w.length > motTrouve.length) motTrouve = w;
      }
    }
    if (motTrouve) conseils.push(`Il contient un mot très courant (« ${motTrouve} »), testé en premier par les pirates.`);
    const n = norm(nom || '').toLowerCase();
    if (n.length >= 3 && low.includes(n)) { bits -= n.length * lb; conseils.push('Il contient le nom du compte.'); }
    if (/(19|20)\d\d/.test(pw)) { bits -= 8; conseils.push('Évitez les années (naissance, mariage…), faciles à deviner.'); }
    if (/(.)\1\1/.test(pw)) conseils.push('Évitez les caractères répétés.');
    bits = Math.max(0, Math.round(bits));
    if (pw.length < MDP_MIN) conseils.unshift(`Utilisez au moins ${MDP_MIN} caractères (actuellement ${pw.length}).`);
    if (pool <= 36 && pw.length < 20) conseils.push('Mélangez majuscules, minuscules, chiffres et symboles, ou allongez-le.');
    const score = bits < 36 ? 0 : bits < 50 ? 1 : bits < 65 ? 2 : bits < 85 ? 3 : 4;
    const ok = pw.length >= MDP_MIN && score >= 3;
    if (!ok && !conseils.length) conseils.push('Ajoutez quelques caractères ou un mot de plus.');
    if (!ok) conseils.push('Astuce : une phrase de 4 ou 5 mots sans lien, par ex. « Girafe-violette mange 7 crêpes ! », est forte et facile à retenir.');
    return { score, bits, conseils, ok, label: ['Très faible', 'Faible', 'Moyen', 'Fort', 'Très fort'][score] };
  }
  // Temps pour deviner, avec ~10 000 essais/s (carte graphique face à 600 000 itérations PBKDF2)
  function tempsCasse(bits) {
    const s = Math.pow(2, bits) / 2 / 1e4;
    if (s < 60) return 'moins d\'une minute';
    if (s < 3600) return Math.round(s / 60) + ' minutes';
    if (s < 86400) return Math.round(s / 3600) + ' heures';
    if (s < 31557600) return Math.round(s / 86400) + ' jours';
    const a = s / 31557600;
    if (a < 1000) return Math.round(a) + ' ans';
    if (a < 1e6) return Math.round(a / 1000) + '000 ans';
    return 'plus d\'un million d\'années';
  }

  // ---------------------------------------------------------------------------
  // Comptes
  // ---------------------------------------------------------------------------
  const comptes = () => rget(SEC + 'comptes') || [];
  const rec = (id) => rget(SEC + 'compte:' + id);
  const saveRec = (r) => rset(SEC + 'compte:' + r.id, r);
  const trouver = (nom) => comptes().find((c) => c.nom.toLowerCase() === String(nom).trim().toLowerCase());

  let session = null; // { id, nom, dek, vault: { data, journal, secoursConfirme } }
  let saveTimer = null, saving = Promise.resolve();

  function journal(type, detail) {
    if (!session) return;
    session.vault.journal.unshift({ t: Date.now(), type, detail: detail || '' });
    session.vault.journal.length = Math.min(session.vault.journal.length, 200);
    planifier();
  }
  function planifier() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(enregistrer, 200);
    if (session) { session.syncSale = true; planifierSync(4000); }
  }
  function enregistrer() {
    clearTimeout(saveTimer);
    if (!session) return saving;
    const s = session;
    saving = saving.then(async () => {
      const r = rec(s.id);
      if (!r) return;
      r.coffre = await sealVault(s.dek, s.vault, s.id);
      saveRec(r);
    }).catch(() => { /* stockage plein ou indisponible */ });
    return saving;
  }

  async function creer(nom, pw) {
    nom = String(nom).trim();
    const id = 'c' + b64(rnd(9)).replace(/[^A-Za-z0-9]/g, '');
    const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const secours = cleSecours();
    // Première création : les données déjà présentes sur l'appareil sont rattachées au compte
    const data = {};
    const migrer = !comptes().length;
    if (migrer) allKeys().filter((k) => k && k.startsWith(PREFIX)).forEach((k) => { data[k] = raw.get.call(LS, k); });
    const vault = { data, horo: {}, journal: [], secoursConfirme: false };
    const r = {
      id, nom, cree: Date.now(), mdpChange: Date.now(), secoursChange: Date.now(), reglagesChange: 0, mdpScore: evaluer(pw, nom).score,
      mdp: await wrap(dek, norm(pw), ITER, id),
      secours: await wrap(dek, secours.replace(/-/g, ''), ITER_SECOURS, id),
      reglages: { verrouMin: 15 },
      garde: { echecs: 0, blocageJusqua: 0, echecsDepuis: [] },
      derniereConnexion: 0
    };
    r.coffre = await sealVault(dek, vault, id);
    saveRec(r);
    rset(SEC + 'comptes', comptes().concat({ id, nom }));
    if (migrer) Object.keys(data).forEach(rdel);
    session = { id, nom, dek, vault };
    journal('creation', Object.keys(data).length ? 'Données existantes de l\'appareil chiffrées dans le compte' : '');
    rset(SEC + 'dernier', id);
    return { secours, migre: Object.keys(data).length };
  }

  // Connexion avec contrôle de l'agent : blocage progressif après plusieurs échecs
  async function connecter(id, pw) {
    const r = rec(id);
    if (!r) throw new Error('Compte introuvable.');
    const g = r.garde;
    if (g.blocageJusqua > Date.now()) return { bloque: (g.blocageJusqua - Date.now()) / 1000 };
    let dek = null;
    try { dek = await unwrap(r.mdp, norm(pw), id); }
    catch (e) {
      // Mot de passe peut-être changé sur un autre appareil synchronisé : on récupère la fiche à jour
      if (await rafraichirFiche(id).catch(() => false)) { try { dek = await unwrap(rec(id).mdp, norm(pw), id); } catch (e2) { dek = null; } }
    }
    if (!dek) {
      const r2 = rec(id); const g2 = r2.garde; // relu : le calcul PBKDF2 prend du temps
      g2.echecs++;
      g2.echecsDepuis = (g2.echecsDepuis || []).concat(Date.now()).slice(-50);
      if (g2.echecs >= ESSAIS_AVANT_BLOCAGE) {
        const s = Math.min(BLOCAGE_MAX_S, BLOCAGE_BASE_S * Math.pow(2, g2.echecs - ESSAIS_AVANT_BLOCAGE));
        g2.blocageJusqua = Date.now() + s * 1000;
      }
      saveRec(r2);
      return { echec: true, restants: Math.max(0, ESSAIS_AVANT_BLOCAGE - g2.echecs), bloque: g2.blocageJusqua > Date.now() ? (g2.blocageJusqua - Date.now()) / 1000 : 0 };
    }
    return ouvrir(rec(id), dek, 'connexion');
  }
  async function ouvrir(r, dek, type) {
    const vault = await openVault(dek, r.coffre, r.id);
    vault.data = vault.data || {}; vault.journal = vault.journal || []; vault.horo = vault.horo || {};
    const alertes = (r.garde.echecsDepuis || []).slice();
    r.garde = { echecs: 0, blocageJusqua: 0, echecsDepuis: [] };
    const precedente = r.derniereConnexion;
    r.derniereConnexion = Date.now();
    saveRec(r);
    session = { id: r.id, nom: r.nom, dek, vault, alertes, precedente };
    alertes.forEach((t) => vault.journal.unshift({ t, type: 'echec', detail: '' }));
    vault.journal.sort((a, b) => b.t - a.t);
    journal(type);
    rset(SEC + 'dernier', r.id);
    return { ok: true };
  }
  async function viaSecours(id, cle, nouveau) {
    const r = rec(id);
    if (r.garde.blocageJusqua > Date.now()) return { bloque: (r.garde.blocageJusqua - Date.now()) / 1000 };
    let dek;
    try { dek = await unwrap(r.secours, normSecours(cle).replace(/-/g, ''), id); }
    catch (e) {
      const r2 = rec(id); r2.garde.echecs++; r2.garde.echecsDepuis = (r2.garde.echecsDepuis || []).concat(Date.now()).slice(-50);
      if (r2.garde.echecs >= ESSAIS_AVANT_BLOCAGE) r2.garde.blocageJusqua = Date.now() + Math.min(BLOCAGE_MAX_S, BLOCAGE_BASE_S * Math.pow(2, r2.garde.echecs - ESSAIS_AVANT_BLOCAGE)) * 1000;
      saveRec(r2);
      return { echec: true };
    }
    r.mdp = await wrap(dek, norm(nouveau), ITER, id);
    r.mdpChange = Date.now(); r.mdpScore = evaluer(nouveau, r.nom).score;
    saveRec(r);
    const res = await ouvrir(r, dek, 'secours');
    journal('mdp', 'Nouveau mot de passe défini avec la clé de secours');
    return res;
  }
  async function verifierMdp(pw) {
    try { await unwrap(rec(session.id).mdp, norm(pw), session.id); return true; } catch (e) { journal('echec-verif'); return false; }
  }

  // ---------------------------------------------------------------------------
  // Interception de localStorage : les clés « horus:… » vivent dans le coffre chiffré
  // ---------------------------------------------------------------------------
  function intercepter() {
    P.getItem = function (k) {
      if (this === LS && session && String(k).startsWith(PREFIX)) return Object.prototype.hasOwnProperty.call(session.vault.data, k) ? session.vault.data[k] : null;
      return raw.get.call(this, k);
    };
    P.setItem = function (k, v) {
      if (this === LS && session && String(k).startsWith(PREFIX)) { session.vault.data[k] = String(v); session.vault.horo[k] = Date.now(); planifier(); return; }
      return raw.set.call(this, k, v);
    };
    P.removeItem = function (k) {
      if (this === LS && session && String(k).startsWith(PREFIX)) { delete session.vault.data[k]; session.vault.horo[k] = Date.now(); planifier(); return; }
      return raw.remove.call(this, k);
    };
  }

  // ---------------------------------------------------------------------------
  // Verrouillage automatique après inactivité
  // ---------------------------------------------------------------------------
  let derniereActivite = Date.now();
  function surveillerInactivite() {
    const bouge = () => { derniereActivite = Date.now(); };
    ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'].forEach((ev) => window.addEventListener(ev, bouge, { passive: true, capture: true }));
    const verifier = () => {
      if (!session) return;
      const min = (rec(session.id) || {}).reglages?.verrouMin || 15;
      if (Date.now() - derniereActivite > min * 60000) verrouiller(`Session verrouillée automatiquement après ${min} min d'inactivité.`, 'auto');
    };
    setInterval(verifier, 10000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { verifier(); if (session) synchroniser().catch(() => {}); } else enregistrer(); });
    window.addEventListener('pagehide', enregistrer);
  }
  async function verrouiller(message, type) {
    if (session) { journal(type === 'auto' ? 'verrou' : type === 'changement' ? 'changement' : 'deconnexion'); await enregistrer(); }
    session = null;
    try { sessionStorage.setItem(SEC + 'message', message || ''); } catch (e) { /* ignoré */ }
    location.reload();
  }

  // ---------------------------------------------------------------------------
  // Styles
  // ---------------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = `
body.horus-locked .topnav, body.horus-locked .bottomnav, body.horus-locked .acct-wrap { display: none !important; }
body.horus-locked { padding-bottom: 0; }
.auth { max-width: 440px; margin: 6vh auto 40px; padding: 0 16px; }
.auth h1 { font-size: 1.5rem; margin: 0 0 6px; }
.auth .panel { padding: 20px; }
.auth .btn { width: 100%; margin-top: 6px; padding: 12px 16px; font-size: 1rem; }
.auth .links { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 14px; font-size: .9rem; }
.auth .links button, .linkbtn { background: none; border: 0; padding: 0; color: var(--s1); font: inherit; cursor: pointer; text-decoration: underline; }
.auth .msg, .sec-msg { border-radius: 10px; padding: 10px 12px; font-size: .9rem; margin: 0 0 14px; }
.msg.err, .sec-msg.err { background: color-mix(in srgb, var(--bad) 14%, transparent); color: var(--text); border-left: 4px solid var(--bad); }
.msg.info, .sec-msg.info { background: var(--surface-2); border-left: 4px solid var(--s1); }
.msg.ok, .sec-msg.ok { background: color-mix(in srgb, var(--good) 14%, transparent); border-left: 4px solid var(--good); }
.acc-list { display: grid; gap: 8px; margin-bottom: 14px; }
.acc-list button { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; padding: 10px 12px; border-radius: 12px; cursor: pointer; }
.acc-list button.on { border-color: var(--s1); box-shadow: 0 0 0 2px color-mix(in srgb, var(--s1) 30%, transparent); }
.avatar { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: var(--brand); color: var(--surface); font-weight: 700; flex: none; }
.pw-wrap { position: relative; }
.pw-wrap button { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); border: 0; background: none; color: var(--muted); cursor: pointer; font-size: .8rem; padding: 6px; }
.meter { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin: 8px 0 4px; }
.meter i { height: 6px; border-radius: 3px; background: var(--surface-2); }
.meter[data-s="0"] i:nth-child(-n+1) { background: var(--bad); }
.meter[data-s="1"] i:nth-child(-n+2) { background: var(--s3); }
.meter[data-s="2"] i:nth-child(-n+3) { background: var(--accent); }
.meter[data-s="3"] i:nth-child(-n+4) { background: var(--good); }
.meter[data-s="4"] i { background: var(--good); }
.pw-info { font-size: .82rem; color: var(--muted); }
.pw-info ul { margin: 6px 0 0; padding-left: 18px; }
.recovery { font: 600 1.05rem/1.6 ui-monospace, Menlo, Consolas, monospace; letter-spacing: .04em; background: var(--surface-2); border: 1px dashed var(--border); border-radius: 10px; padding: 12px; text-align: center; word-break: break-word; user-select: all; }
.check { display: flex; gap: 8px; align-items: flex-start; font-size: .9rem; margin: 12px 0; }
.acct-wrap { position: relative; margin-left: auto; }
.acct-btn { border: 0; font: inherit; cursor: pointer; }
.acct-btn .caret { color: var(--muted); font-size: .75rem; }
.acct-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 30; min-width: 240px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,.14); padding: 6px; display: grid; }
.acct-menu[hidden] { display: none; }
.acct-menu a, .acct-menu button { display: block; text-align: left; width: 100%; border: 0; background: none; color: var(--text); font: inherit; font-size: .92rem; padding: 10px 12px; border-radius: 8px; text-decoration: none; cursor: pointer; }
.acct-menu a:hover, .acct-menu button:hover, .acct-menu :focus-visible { background: var(--surface-2); }
.acct-btn { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; color: var(--text); font-size: .9rem; padding: 4px 10px 4px 4px; border-radius: 999px; background: var(--surface-2); max-width: 46vw; }
.acct-btn span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.acct-btn .avatar { width: 26px; height: 26px; font-size: .8rem; }
.acct-btn.active { outline: 2px solid var(--s1); }
.acct-wrap ~ .install { margin-left: 8px; }
.have-acc { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 4px; }
.have-acc span { font-weight: 600; }
.sec-grid { display: grid; gap: 16px; grid-template-columns: 1fr; }
@media (min-width: 900px) { .sec-grid { grid-template-columns: 1fr 1fr; } }
.sec-score { display: flex; align-items: center; gap: 16px; }
.sec-ring { --v: 0; width: 84px; height: 84px; border-radius: 50%; flex: none; display: grid; place-items: center;
  background: conic-gradient(var(--c, var(--good)) calc(var(--v) * 1%), var(--surface-2) 0); }
.sec-ring b { display: grid; place-items: center; width: 66px; height: 66px; border-radius: 50%; background: var(--surface); font-size: 1.2rem; }
.sec-checks { list-style: none; padding: 0; margin: 12px 0 0; }
.sec-checks li { display: flex; gap: 10px; padding: 8px 0; border-top: 1px solid var(--border); font-size: .92rem; }
.sec-checks li:first-child { border-top: 0; }
.sec-checks .st { flex: none; width: 22px; text-align: center; }
.sec-checks small { display: block; color: var(--muted); }
.journal { list-style: none; padding: 0; margin: 0; max-height: 340px; overflow: auto; font-size: .88rem; }
.journal li { display: flex; gap: 10px; padding: 7px 0; border-top: 1px solid var(--border); }
.journal li:first-child { border-top: 0; }
.journal time { color: var(--muted); flex: none; width: 140px; }
.journal .bad { color: var(--bad); font-weight: 600; }
.sec-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.sync-qr { width: 200px; max-width: 70%; margin: 0 auto 12px; background: #fff; border-radius: 10px; padding: 6px; }
.sync-qr svg { display: block; width: 100%; height: auto; }
.sec-banner { max-width: 1180px; margin: 12px auto 0; padding: 0 16px; }
.sec-banner > div { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
`;
  document.head.appendChild(style);

  // ---------------------------------------------------------------------------
  // Écrans de connexion
  // ---------------------------------------------------------------------------
  const root = () => document.getElementById('app');
  const initiale = (n) => esc((n || '?').trim().charAt(0).toUpperCase());
  let messageInitial = '';
  let choisirCompte = false; // après « Changer de compte » : on ne présélectionne pas le compte précédent
  try {
    messageInitial = sessionStorage.getItem(SEC + 'message') || ''; sessionStorage.removeItem(SEC + 'message');
    choisirCompte = sessionStorage.getItem(SEC + 'choisir') === '1'; sessionStorage.removeItem(SEC + 'choisir');
  } catch (e) { /* ignoré */ }

  function champMdp(id, label, autocomplete, extra) {
    return `<div class="field"><label for="${id}">${label}</label>
      <div class="inp pw-wrap"><input id="${id}" type="password" autocomplete="${autocomplete}" required ${extra || ''}>
      <button type="button" data-voir="${id}" aria-label="Afficher le mot de passe">Afficher</button></div></div>`;
  }
  function jauge(id) {
    return `<div class="meter" id="${id}-m" data-s="-1" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
      <div class="pw-info" id="${id}-i" aria-live="polite">L'agent de sécurité vérifie votre mot de passe pendant la saisie.</div>`;
  }
  function brancherJauge(form, pwId, nomFn) {
    const inp = form.querySelector('#' + pwId);
    const m = form.querySelector('#' + pwId + '-m'), info = form.querySelector('#' + pwId + '-i');
    const maj = () => {
      const e = evaluer(inp.value, nomFn());
      m.dataset.s = inp.value ? e.score : -1;
      info.innerHTML = !inp.value ? 'L\'agent de sécurité vérifie votre mot de passe pendant la saisie.'
        : `<strong>${e.label}</strong> · temps estimé pour le deviner : ${tempsCasse(e.bits)}` +
          (e.ok ? ' ✓' : '') + (e.conseils.length ? '<ul>' + e.conseils.map((c) => `<li>${esc(c)}</li>`).join('') + '</ul>' : '');
    };
    inp.addEventListener('input', maj);
    return () => evaluer(inp.value, nomFn());
  }
  function brancherVoir(el) {
    el.querySelectorAll('[data-voir]').forEach((b) => b.addEventListener('click', () => {
      const i = el.querySelector('#' + b.dataset.voir);
      const v = i.type === 'password';
      i.type = v ? 'text' : 'password';
      b.textContent = v ? 'Masquer' : 'Afficher';
    }));
  }
  function occupe(form, on, texte) {
    const b = form.querySelector('button[type="submit"]');
    b.disabled = on;
    if (on) { b.dataset.t = b.textContent; b.textContent = texte || 'Vérification…'; } else if (b.dataset.t) b.textContent = b.dataset.t;
  }
  const msg = (cls, html) => html ? `<div class="msg ${cls}" role="${cls === 'err' ? 'alert' : 'status'}">${html}</div>` : '';

  function ecranConnexion(info) {
    const liste = comptes();
    if (!liste.length) return ecranCreation(info);
    let choisi = rget(SEC + 'dernier');
    if (!liste.some((c) => c.id === choisi)) choisi = liste[0].id;
    const changement = choisirCompte; choisirCompte = false;
    if (changement && liste.length > 1) choisi = null;
    root().innerHTML = `<section class="auth">
      <h1>${changement ? 'Changer de compte' : 'Bonjour 👋'}</h1><p class="lead">${changement ? 'Quel compte voulez-vous ouvrir ?' : 'Connectez-vous à votre compte Horus.'}</p>
      ${msg('info', esc(info || ''))}
      <form class="panel form" id="fLogin" novalidate>
        <div class="acc-list" role="radiogroup" aria-label="Compte">${liste.map((c) =>
          `<button type="button" role="radio" data-id="${esc(c.id)}"><span class="avatar">${initiale(c.nom)}</span><span>${esc(c.nom)}</span></button>`).join('')}</div>
        <div id="lMsg"></div>
        ${champMdp('lPw', 'Mot de passe', 'current-password')}
        <button type="submit" class="btn">Se connecter</button>
        <div class="links"><button type="button" id="lNew">Créer un autre compte</button><button type="button" id="lForgot">Mot de passe oublié ?</button></div>
        <div class="links"><button type="button" id="lImport">Mon compte est sur un autre appareil</button></div>
      </form>
      <p class="footer-note">Vos données sont chiffrées sur cet appareil avec votre mot de passe. ${SYNC_ON ? 'Si vous activez la synchronisation, seule leur version chiffrée est envoyée.' : 'Elles ne quittent jamais l\'appareil.'}</p>
    </section>`;
    const f = document.getElementById('fLogin');
    const sel = (id) => { choisi = id; f.querySelectorAll('.acc-list button').forEach((b) => { const on = b.dataset.id === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); etatBlocage(); };
    f.querySelectorAll('.acc-list button').forEach((b) => b.addEventListener('click', () => { sel(b.dataset.id); f.querySelector('#lPw').focus(); }));
    let tick = null;
    function etatBlocage() {
      clearInterval(tick);
      const out = f.querySelector('#lMsg'), btn = f.querySelector('button[type="submit"]');
      const r = rec(choisi);
      const reste = r ? (r.garde.blocageJusqua - Date.now()) / 1000 : 0;
      if (reste > 0) {
        btn.disabled = true;
        const upd = () => {
          const s = (rec(choisi).garde.blocageJusqua - Date.now()) / 1000;
          if (s <= 0) { clearInterval(tick); btn.disabled = false; out.innerHTML = msg('info', 'Vous pouvez réessayer.'); return; }
          out.innerHTML = msg('err', `🛡️ Trop de tentatives échouées. L'agent de sécurité bloque ce compte encore <strong>${dureeFr(s)}</strong>.`);
        };
        upd(); tick = setInterval(upd, 1000);
      } else { btn.disabled = false; out.innerHTML = ''; }
    }
    sel(choisi);
    brancherVoir(f);
    f.querySelector('#lNew').addEventListener('click', () => ecranCreation());
    f.querySelector('#lImport').addEventListener('click', () => ecranImport());
    f.querySelector('#lForgot').addEventListener('click', () => ecranSecours(choisi));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = f.querySelector('#lPw').value;
      if (!choisi) { f.querySelector('#lMsg').innerHTML = msg('err', 'Choisissez d\'abord un compte dans la liste.'); return; }
      if (!pw) return;
      occupe(f, true);
      const res = await connecter(choisi, pw);
      occupe(f, false);
      if (res.ok) return demarrer();
      f.querySelector('#lPw').value = '';
      if (res.bloque) return etatBlocage();
      f.querySelector('#lMsg').innerHTML = msg('err', 'Mot de passe incorrect.' + (res.restants && res.restants <= 3 ? ` Encore ${res.restants} essai${res.restants > 1 ? 's' : ''} avant un blocage temporaire.` : ''));
      f.querySelector('#lPw').focus();
    });
    setTimeout(() => f.querySelector('#lPw').focus(), 50);
  }

  function ecranCreation(info) {
    const premier = !comptes().length;
    const existantes = premier && allKeys().some((k) => k && k.startsWith(PREFIX));
    root().innerHTML = `<section class="auth">
      <h1>${premier ? 'Bienvenue sur Horus' : 'Nouveau compte'}</h1>
      <p class="lead">Créez votre compte personnel. Vos données seront chiffrées avec votre mot de passe.</p>
      ${msg('info', esc(info || ''))}
      ${existantes ? msg('info', 'Des données Horus sont déjà présentes sur cet appareil : elles seront rattachées à ce compte et chiffrées.') : ''}
      <div class="panel have-acc"><span>Vous avez déjà un compte Horus ?</span><button type="button" class="btn ghost" id="nLogin">Se connecter</button></div>
      <h2 class="section-title">Créer un compte</h2>
      <form class="panel form" id="fNew" novalidate>
        <div id="nMsg"></div>
        <div class="field"><label for="nNom">Nom du compte <span class="hint">prénom ou pseudo</span></label>
          <div class="inp"><input id="nNom" type="text" autocomplete="username" maxlength="40" required></div></div>
        ${champMdp('nPw', 'Mot de passe', 'new-password')}
        ${jauge('nPw')}
        ${champMdp('nPw2', 'Confirmez le mot de passe', 'new-password')}
        <button type="submit" class="btn">Créer mon compte</button>
      </form>
    </section>`;
    const f = document.getElementById('fNew');
    brancherVoir(f);
    const eval_ = brancherJauge(f, 'nPw', () => f.querySelector('#nNom').value);
    document.getElementById('nLogin').addEventListener('click', () => (comptes().length ? ecranConnexion() : ecranImport()));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = f.querySelector('#nMsg');
      const nom = f.querySelector('#nNom').value.trim(), pw = f.querySelector('#nPw').value, pw2 = f.querySelector('#nPw2').value;
      if (!nom) return out.innerHTML = msg('err', 'Indiquez un nom de compte.');
      if (trouver(nom)) return out.innerHTML = msg('err', 'Ce nom de compte existe déjà sur cet appareil.');
      const ev = eval_();
      if (!ev.ok) return out.innerHTML = msg('err', 'L\'agent de sécurité refuse ce mot de passe : il n\'est pas assez fort. Suivez les conseils sous le champ.');
      if (pw !== pw2) return out.innerHTML = msg('err', 'Les deux mots de passe ne sont pas identiques.');
      occupe(f, true, 'Création et chiffrement…');
      try {
        const res = await creer(nom, pw);
        ecranCleSecours(res.secours, true);
      } catch (err) {
        occupe(f, false);
        out.innerHTML = msg('err', 'Impossible de créer le compte sur cet appareil (stockage plein ou bloqué).');
      }
    });
    setTimeout(() => f.querySelector('#nNom').focus(), 50);
  }

  function ecranCleSecours(cle, apresCreation, cible) {
    const html = `<section class="auth" style="${cible ? 'margin:0;max-width:none;padding:0' : ''}">
      ${cible ? '' : '<h1>Votre clé de secours</h1>'}
      <div class="panel">
        <p style="margin-top:0">Si vous oubliez votre mot de passe, cette clé est <strong>le seul moyen</strong> de récupérer vos données : personne d'autre, pas même Horus, ne peut les déchiffrer.</p>
        <div class="recovery" id="rKey">${esc(cle)}</div>
        <div class="sec-actions"><button type="button" class="btn ghost" id="rCopy">Copier</button><button type="button" class="btn ghost" id="rSave">Télécharger en fichier</button></div>
        <p class="note">Notez-la sur papier ou dans un gestionnaire de mots de passe, <strong>pas</strong> dans un fichier à côté de vos données. Elle ne sera plus affichée.</p>
        <label class="check"><input type="checkbox" id="rOk"> J'ai mis ma clé de secours en lieu sûr.</label>
        <button type="button" class="btn" id="rNext" disabled>${apresCreation ? 'Accéder à Horus' : 'Terminé'}</button>
      </div></section>`;
    const el = cible || root();
    el.innerHTML = html;
    el.querySelector('#rOk').addEventListener('change', (e) => { el.querySelector('#rNext').disabled = !e.target.checked; });
    el.querySelector('#rCopy').addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText(cle); e.target.textContent = 'Copiée ✓'; } catch (err) { e.target.textContent = 'Sélectionnez la clé'; }
    });
    el.querySelector('#rSave').addEventListener('click', () => {
      const blob = new Blob([`Horus — clé de secours du compte « ${session.nom} »\n\n${cle}\n\nCréée le ${dateFr(Date.now())}. À conserver en lieu sûr.\n`], { type: 'text/plain' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'horus-cle-de-secours.txt'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    el.querySelector('#rNext').addEventListener('click', () => {
      session.vault.secoursConfirme = true; journal('secours-ok');
      if (apresCreation) demarrer(); else if (window.Horus) window.Horus.render();
    });
  }

  // ---------------------------------------------------------------------------
  // Compte sur un autre appareil : export / import du compte chiffré
  // ---------------------------------------------------------------------------
  function ecranImport(info, codeInitial) {
    const aDesComptes = comptes().length > 0;
    root().innerHTML = `<section class="auth">
      <h1>Se connecter</h1>
      ${msg('info', esc(info || ''))}
      ${SYNC_ON ? `<form class="panel form" id="fCode" novalidate style="margin-bottom:16px">
        <p style="margin-top:0"><strong>Avec un code de synchronisation</strong></p>
        <p class="pw-info">Sur l'appareil où se trouve votre compte : <em>Mon compte → Ajouter un appareil</em>. Scannez le QR code affiché ou saisissez le code ci-dessous.</p>
        <div id="cMsg"></div>
        <div class="field"><label for="cCode">Code de synchronisation</label>
          <div class="inp"><input id="cCode" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-…" value="${esc(codeInitial ? codeLisible(codeInitial) : '')}" style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.85rem"></div></div>
        <button type="submit" class="btn">Récupérer mon compte</button>
      </form>` : ''}
      <div class="panel">
        ${SYNC_ON ? '<p style="margin-top:0"><strong>Ou avec un fichier de compte</strong></p>' : ''}
        <p style="margin-top:0">${aDesComptes ? 'Votre compte n\'apparaît pas dans la liste ?' : 'Aucun compte n\'est encore enregistré sur cet appareil.'}
        ${SYNC_ON ? 'Sans synchronisation, vous pouvez aussi copier votre compte par un fichier chiffré.' : 'Pour votre sécurité, un compte Horus et ses données restent chiffrés <strong>sur l\'appareil où il a été créé</strong> : rien n\'est stocké sur Internet.'}</p>
        <p><strong>Pour retrouver votre compte ici :</strong></p>
        <ol style="padding-left:20px;margin:0 0 12px">
          <li>Sur l'appareil où se trouve votre compte, ouvrez Horus, puis <em>Mon compte → Exporter mon compte</em>.</li>
          <li>Transférez le fichier obtenu sur cet appareil (mail, clé USB, cloud…). Il est chiffré : il ne peut pas être lu sans votre mot de passe.</li>
          <li>Importez-le ci-dessous, puis connectez-vous avec votre mot de passe habituel.</li>
        </ol>
        <div id="iMsg"></div>
        <label class="btn" style="width:100%;margin-top:6px;padding:12px 16px">Importer mon fichier de compte<input type="file" id="iFile" accept=".json,application/json" hidden></label>
        <div class="links">${aDesComptes ? '<button type="button" id="iBack">← Retour à la connexion</button>' : '<button type="button" id="iNew">Je n\'ai pas encore de compte : en créer un</button>'}</div>
      </div></section>`;
    const el = root();
    const back = el.querySelector('#iBack'), nouv = el.querySelector('#iNew');
    if (back) back.addEventListener('click', () => ecranConnexion());
    if (nouv) nouv.addEventListener('click', () => ecranCreation());
    const fc = el.querySelector('#fCode');
    if (fc) fc.addEventListener('submit', async (e) => {
      e.preventDefault();
      occupe(fc, true, 'Recherche du compte…');
      try {
        const res = await lierAvecCode(fc.querySelector('#cCode').value);
        ecranConnexion(`Compte « ${res.nom} » retrouvé. Connectez-vous avec votre mot de passe habituel : vos données vont se synchroniser.`);
      } catch (err) { occupe(fc, false); fc.querySelector('#cMsg').innerHTML = msg('err', esc(err.message)); }
    });
    el.querySelector('#iFile').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const out = el.querySelector('#iMsg');
      try {
        const res = importer(JSON.parse(await file.text()));
        rset(SEC + 'dernier', res.id);
        ecranConnexion(res.remplace ? `Compte « ${res.nom} » mis à jour depuis le fichier. Connectez-vous.` : `Compte « ${res.nom} » importé. Connectez-vous avec votre mot de passe.`);
      } catch (err) {
        out.innerHTML = msg('err', esc(err instanceof SyntaxError ? 'Fichier illisible.' : err.message));
        e.target.value = '';
      }
    });
  }

  // Vérifie une fiche de compte venue de l'extérieur (fichier ou serveur) et la remet en forme
  function nettoyer(r) {
    const valide = (w) => w && typeof w.salt === 'string' && typeof w.iv === 'string' && typeof w.ct === 'string' && Number.isInteger(w.iter) && w.iter >= 10000;
    if (!r || typeof r.id !== 'string' || !/^c[A-Za-z0-9]+$/.test(r.id) || typeof r.nom !== 'string' || !r.nom.trim()
      || !valide(r.mdp) || !valide(r.secours) || !r.coffre || typeof r.coffre.iv !== 'string' || typeof r.coffre.ct !== 'string') {
      throw new Error('Ce fichier n\'est pas un compte Horus valide.');
    }
    return {
      id: r.id, nom: r.nom.trim().slice(0, 40), cree: +r.cree || Date.now(), mdpChange: +r.mdpChange || Date.now(), mdpScore: +r.mdpScore || 0,
      secoursChange: +r.secoursChange || 0, reglagesChange: +r.reglagesChange || 0,
      mdp: r.mdp, secours: r.secours, coffre: r.coffre,
      reglages: { verrouMin: [5, 10, 15, 30, 60].includes(r.reglages && r.reglages.verrouMin) ? r.reglages.verrouMin : 15 },
      garde: { echecs: 0, blocageJusqua: 0, echecsDepuis: [] }, derniereConnexion: +r.derniereConnexion || 0
    };
  }

  function importer(obj) {
    const propre = nettoyer(obj && obj.format === 'horus-compte' ? obj.compte : null);
    const homonyme = trouver(propre.nom);
    if (homonyme && homonyme.id !== propre.id) throw new Error(`Un autre compte nommé « ${propre.nom} » existe déjà sur cet appareil.`);
    const remplace = !!rec(propre.id);
    saveRec(propre);
    if (!remplace) rset(SEC + 'comptes', comptes().concat({ id: propre.id, nom: propre.nom }));
    return { id: propre.id, nom: propre.nom, remplace };
  }

  async function exporter() {
    journal('export');
    await enregistrer();
    const r = rec(session.id);
    const { garde, ...compte } = r; // l'historique des échecs reste sur cet appareil
    const blob = new Blob([JSON.stringify({ format: 'horus-compte', version: 1, exporte: new Date().toISOString(), compte })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `horus-compte-${session.nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------------------------------------------------------------------------
  // Synchronisation entre appareils
  // Le serveur (Supabase, voir outils/supabase-sync.sql) ne reçoit que la fiche du compte telle qu'elle est
  // stockée ici : coffre chiffré AES-256 et clé de données chiffrée par le mot de passe. Il ne peut rien lire.
  // L'accès à la copie du serveur passe par un code de synchronisation de 140 bits, propre au compte.
  // ---------------------------------------------------------------------------
  const CFG = window.HORUS_SYNC || {};
  const SYNC_ON = !!(CFG.url && CFG.cle && window.fetch);
  const syncEtat = (id) => rget(SEC + 'sync:' + id);
  const syncSave = (id, e) => rset(SEC + 'sync:' + id, e);
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const sha = async (t) => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
  const normCode = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const codeLisible = (c) => (normCode(c).match(/.{1,4}/g) || []).join('-');
  const CODE_LONG = 28;
  function nouveauCode() { const b = rnd(CODE_LONG); let c = ''; b.forEach((x) => { c += B32[x & 31]; }); return c; }
  async function identSync(code) {
    code = normCode(code);
    return { p_id: (await sha('horus-sync-id:' + code)).slice(0, 40), p_jeton: await sha('horus-sync-jeton:' + code) };
  }
  async function rpc(fn, args) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
    let res, txt;
    try {
      res = await fetch(CFG.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
        method: 'POST', signal: ctl.signal, cache: 'no-store',
        headers: Object.assign({ apikey: CFG.cle, 'Content-Type': 'application/json' }, /^eyJ/.test(CFG.cle) ? { Authorization: 'Bearer ' + CFG.cle } : {}), // clé « sb_publishable_… » : en-tête apikey seul
        body: JSON.stringify(args)
      });
      txt = await res.text();
    } catch (e) { throw new Error('Pas de connexion au serveur de synchronisation.'); }
    finally { clearTimeout(t); }
    if (!res.ok) {
      let m = ''; try { m = JSON.parse(txt).message || ''; } catch (e) { /* ignoré */ }
      throw new Error(/acces refuse/.test(m) ? 'Code de synchronisation refusé par le serveur.' : 'Le serveur de synchronisation ne répond pas correctement.');
    }
    return txt ? JSON.parse(txt) : null;
  }
  const lireDistant = async (code) => rpc('horus_lire', await identSync(code));
  const ecrireDistant = async (code, donnees, version) => rpc('horus_ecrire', Object.assign(await identSync(code), { p_donnees: donnees, p_version: version }));
  const supprimerDistant = async (code) => rpc('horus_supprimer', await identSync(code));
  const pourEnvoi = (r) => { const { garde, derniereConnexion, ...c } = r; return c; }; // le compteur d'échecs reste local

  // Fusion clé par clé : la modification la plus récente l'emporte (suppressions comprises)
  function fusionnerCoffre(loc, dist) {
    const dh = dist.horo || {}, dd = dist.data || {}, a = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    let change = false;
    new Set(Object.keys(dd).concat(Object.keys(dh))).forEach((k) => {
      if (!k.startsWith(PREFIX)) return;
      const tl = loc.horo[k] || 0, tr = dh[k] || 0;
      if (tr > tl || (tr === 0 && tl === 0 && !a(loc.data, k) && a(dd, k))) {
        if (a(dd, k)) { if (loc.data[k] !== String(dd[k])) { loc.data[k] = String(dd[k]); change = true; } }
        else if (a(loc.data, k)) { delete loc.data[k]; change = true; }
        if (tr) loc.horo[k] = tr;
      }
    });
    const vus = new Set(loc.journal.map((e) => e.t + '|' + e.type + '|' + e.detail));
    (dist.journal || []).forEach((e) => { if (e && e.t && !vus.has(e.t + '|' + e.type + '|' + e.detail)) loc.journal.push(e); });
    loc.journal.sort((x, y) => y.t - x.t);
    loc.journal.length = Math.min(loc.journal.length, 200);
    return change;
  }
  // Fiche : mot de passe, clé de secours et réglages les plus récents
  function fusionnerFiche(r, d) {
    if ((d.mdpChange || 0) > (r.mdpChange || 0)) { r.mdp = d.mdp; r.mdpChange = d.mdpChange; r.mdpScore = d.mdpScore; }
    const sec = (d.secoursChange || 0) > (r.secoursChange || 0);
    if (sec) { r.secours = d.secours; r.secoursChange = d.secoursChange; }
    if ((d.reglagesChange || 0) > (r.reglagesChange || 0)) { r.reglages = d.reglages; r.reglagesChange = d.reglagesChange; }
    return sec;
  }

  // Avant la connexion : récupère le mot de passe à jour s'il a été changé sur un autre appareil
  async function rafraichirFiche(id) {
    const etat = syncEtat(id);
    if (!SYNC_ON || !etat) return false;
    const dist = await lireDistant(etat.code);
    if (!dist || !dist.donnees) return false;
    const d = nettoyer(dist.donnees), r = rec(id);
    if (d.id !== id || (d.mdpChange || 0) <= (r.mdpChange || 0)) return false;
    fusionnerFiche(r, d); saveRec(r);
    return true;
  }

  let syncEnCours = null, syncTimer = null, syncEncore = false;
  function planifierSync(ms) {
    if (!SYNC_ON || !session || !syncEtat(session.id)) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => synchroniser().catch(() => { /* réessai plus tard */ }), ms);
  }
  function synchroniser() {
    if (syncEnCours) { syncEncore = true; return syncEnCours; }
    syncEnCours = (async () => {
      let change = false;
      try {
        do { syncEncore = false; if ((await syncUneFois()).change) change = true; } while (syncEncore && session);
      } finally { syncEnCours = null; }
      if (change && modulesCharges) annoncerChangement();
      return { change };
    })();
    return syncEnCours;
  }
  async function syncUneFois() {
    const s = session;
    const etat = s && SYNC_ON ? syncEtat(s.id) : null;
    if (!etat) return { change: false };
    const garder = (maj) => { if (syncEtat(s.id)) syncSave(s.id, Object.assign(etat, maj)); };
    let change = false;
    try {
      for (let essai = 0; essai < 4; essai++) {
        await enregistrer();
        const dist = await lireDistant(etat.code);
        if (session !== s) return { change };
        let version = 0;
        if (dist && dist.donnees) {
          const d = nettoyer(dist.donnees);
          if (d.id !== s.id) throw new Error('Ce code de synchronisation appartient à un autre compte.');
          version = +dist.version;
          if (version === etat.version && !s.syncSale) { garder({ derniere: Date.now(), erreur: '' }); return { change }; }
          if (version !== etat.version) {
            let dv;
            try { dv = await openVault(s.dek, d.coffre, s.id); } catch (e) { throw new Error('La copie du serveur ne peut pas être déchiffrée avec ce compte.'); }
            if (session !== s) return { change };
            const r = rec(s.id);
            if (fusionnerFiche(r, d)) s.vault.secoursConfirme = !!dv.secoursConfirme;
            saveRec(r);
            if (fusionnerCoffre(s.vault, dv)) change = true;
          }
        } else if (etat.version > 0) {
          // La synchronisation a été arrêtée depuis un autre appareil
          rdel(SEC + 'sync:' + s.id);
          journal('sync-off', 'Arrêtée depuis un autre appareil : les données restent sur celui-ci');
          return { change };
        }
        s.syncSale = false;
        await enregistrer();
        const res = await ecrireDistant(etat.code, pourEnvoi(rec(s.id)), version);
        if (res && res.ok) { garder({ version: +res.version, derniere: Date.now(), erreur: '' }); return { change }; }
        // Un autre appareil a envoyé entre-temps : on refusionne
      }
      throw new Error('Plusieurs appareils envoient en même temps : nouvel essai dans un instant.');
    } catch (e) {
      s.syncSale = true;
      garder({ erreur: e.message, essai: Date.now() });
      planifierSync(60000);
      throw e;
    }
  }

  // Des données sont arrivées d'un autre appareil alors que l'appli est ouverte : on recharge l'affichage
  function annoncerChangement() {
    if (!session) return;
    if (document.visibilityState !== 'visible' || Date.now() - derniereActivite > 20000) return recharger();
    if (document.getElementById('syncBanner')) return;
    const d = document.createElement('div');
    d.className = 'sec-banner'; d.id = 'syncBanner';
    d.innerHTML = `<div class="sec-msg info" role="status"><span>🔄 Des modifications faites sur un autre appareil ont été reçues.</span>
      <span><button type="button" class="linkbtn">Afficher</button></span></div>`;
    d.querySelector('button').addEventListener('click', recharger);
    root().parentNode.insertBefore(d, root());
  }
  // Recharge la page sans redemander le mot de passe : la clé passe 20 s dans la mémoire de l'onglet, puis est effacée
  async function recharger() {
    if (!session) return location.reload();
    await enregistrer();
    try {
      const k = b64(await crypto.subtle.exportKey('raw', session.dek));
      sessionStorage.setItem(SEC + 'reprise', JSON.stringify({ id: session.id, k, t: Date.now() }));
    } catch (e) { /* on redemandera le mot de passe */ }
    session = null;
    location.reload();
  }
  async function reprendre(rep) {
    const r = rec(rep.id);
    const dek = await crypto.subtle.importKey('raw', unb64(rep.k), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    const vault = await openVault(dek, r.coffre, r.id);
    vault.data = vault.data || {}; vault.journal = vault.journal || []; vault.horo = vault.horo || {};
    session = { id: r.id, nom: r.nom, dek, vault, alertes: [], precedente: r.derniereConnexion };
    return demarrer();
  }

  // Nouvel appareil : récupère le compte grâce au code de synchronisation
  async function lierAvecCode(code) {
    if (!SYNC_ON) throw new Error('La synchronisation n\'est pas disponible sur cette version d\'Horus.');
    if (normCode(code).length !== CODE_LONG) throw new Error(`Le code comporte ${CODE_LONG} caractères (7 groupes de 4).`);
    const dist = await lireDistant(code);
    if (!dist || !dist.donnees) throw new Error('Aucun compte ne correspond à ce code. Vérifiez-le sur votre autre appareil (Mon compte → Ajouter un appareil).');
    const d = nettoyer(dist.donnees);
    let res;
    if (rec(d.id)) { // déjà présent ici (ancien import) : on fusionnera à la connexion
      const r = rec(d.id); fusionnerFiche(r, d); saveRec(r);
      res = { id: d.id, nom: r.nom, remplace: true };
    } else res = importer({ format: 'horus-compte', compte: dist.donnees });
    syncSave(d.id, { code: normCode(code), version: 0, derniere: 0, erreur: '' });
    rset(SEC + 'dernier', d.id);
    return res;
  }

  function chargerQr() {
    return window.qrcode ? Promise.resolve() : new Promise((ok, ko) => {
      const n = document.createElement('script'); n.src = 'qrcode.js'; n.onload = ok; n.onerror = ko; document.head.appendChild(n);
    });
  }
  function afficherCode(out, code) {
    const lien = location.href.split('#')[0] + '#lier=' + codeLisible(code);
    out.innerHTML = `<div style="margin-top:14px">
      <p><strong>Sur votre autre appareil</strong> (téléphone, ordinateur) :</p>
      <ol style="padding-left:20px;margin:0 0 12px;font-size:.92rem">
        <li>Scannez ce QR code avec l'appareil photo, <em>ou</em> ouvrez Horus puis « Mon compte est sur un autre appareil » et saisissez le code.</li>
        <li>Connectez-vous avec votre mot de passe habituel.</li>
      </ol>
      <div class="sync-qr" id="syncQr"></div>
      <div class="recovery">${esc(codeLisible(code))}</div>
      <p class="pw-info">Ce code donne accès à la copie chiffrée de votre compte, illisible sans votre mot de passe. Ne le partagez pas. Vous pouvez le réafficher à tout moment ici.</p>
    </div>`;
    chargerQr().then(() => {
      const q = window.qrcode(0, 'M'); q.addData(lien); q.make();
      out.querySelector('#syncQr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    }).catch(() => { const z = out.querySelector('#syncQr'); if (z) z.remove(); });
  }

  // Panneau « Synchronisation entre appareils » de la page Mon compte
  function panneauSync(box) {
    const etat = syncEtat(session.id);
    if (!SYNC_ON) {
      box.innerHTML = `<p class="pw-info">La synchronisation automatique n'est pas encore activée sur cette version d'Horus. En attendant, « Exporter mon compte » permet de copier votre compte sur un autre appareil.</p>`;
      return;
    }
    if (!etat) {
      box.innerHTML = `<p class="pw-info" style="font-size:.9rem">Retrouvez vos données à jour sur votre téléphone et votre ordinateur. Elles sont chiffrées sur cet appareil avant d'être envoyées : le serveur ne reçoit qu'un coffre illisible, jamais votre mot de passe.</p>
        <div class="sec-actions"><button type="button" class="btn" data-s="activer">Activer la synchronisation</button></div><div class="s-out"></div>`;
    } else {
      const statut = etat.erreur ? msg('err', '⚠️ ' + esc(etat.erreur))
        : msg('ok', etat.derniere ? `✅ Synchronisé le ${dateFr(etat.derniere)}. Les modifications partent toutes seules.` : 'Première synchronisation en cours…');
      box.innerHTML = `${statut}
        <div class="sec-actions">
          <button type="button" class="btn" data-s="maintenant">Synchroniser maintenant</button>
          <button type="button" class="btn ghost" data-s="code">Ajouter un appareil</button>
          <button type="button" class="btn ghost" data-s="arreter">Arrêter la synchronisation</button>
        </div><div class="s-out"></div>`;
    }
    const out = box.querySelector('.s-out');
    const motDePasse = (texte, bouton, suite) => {
      out.innerHTML = `<form class="form" novalidate style="margin-top:14px"><p class="pw-info">${texte}</p><div class="s-msg"></div>
        ${champMdp('sPw', 'Mot de passe', 'current-password')}<button type="submit" class="btn">${bouton}</button></form>`;
      const f = out.querySelector('form'); brancherVoir(f);
      f.addEventListener('submit', async (e) => {
        e.preventDefault(); occupe(f, true);
        if (!(await verifierMdp(f.querySelector('#sPw').value))) { occupe(f, false); f.querySelector('.s-msg').innerHTML = msg('err', 'Mot de passe incorrect.'); return; }
        try { await suite(); } catch (err) { occupe(f, false); f.querySelector('.s-msg').innerHTML = msg('err', esc(err.message)); }
      });
    };
    box.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.s;
      if (act === 'activer') {
        b.disabled = true; out.innerHTML = msg('info', 'Envoi du coffre chiffré…');
        const code = nouveauCode();
        syncSave(session.id, { code, version: 0, derniere: 0, erreur: '' });
        session.syncSale = true;
        try { await synchroniser(); } catch (e) { rdel(SEC + 'sync:' + session.id); b.disabled = false; out.innerHTML = msg('err', esc(e.message)); return; }
        journal('sync-on');
        panneauSync(box);
        afficherCode(box.querySelector('.s-out'), code);
      }
      if (act === 'maintenant') {
        b.disabled = true;
        try { await synchroniser(); } catch (e) { /* affiché ci-dessous */ }
        panneauSync(box);
      }
      if (act === 'code') motDePasse('Pour afficher le code d\'ajout d\'appareil, confirmez votre mot de passe.', 'Afficher le code', async () => {
        journal('sync-appareil'); afficherCode(out, syncEtat(session.id).code);
      });
      if (act === 'arreter') {
        out.innerHTML = `<div style="margin-top:14px"><p class="pw-info">Vos données restent sur chaque appareil, elles ne se mettront simplement plus à jour entre eux.</p>
          <div class="sec-actions"><button type="button" class="btn ghost" data-x="ici">Sur cet appareil seulement</button>
          <button type="button" class="btn danger" data-x="partout">Partout, et effacer la copie du serveur</button></div></div>`;
        out.querySelector('[data-x="ici"]').addEventListener('click', () => {
          rdel(SEC + 'sync:' + session.id); journal('sync-off', 'Sur cet appareil'); panneauSync(box);
        });
        out.querySelector('[data-x="partout"]').addEventListener('click', () => motDePasse('La copie chiffrée sera effacée du serveur et vos autres appareils arrêteront de se synchroniser.', 'Arrêter partout', async () => {
          await supprimerDistant(syncEtat(session.id).code);
          rdel(SEC + 'sync:' + session.id); journal('sync-off', 'Copie du serveur effacée'); panneauSync(box);
          box.querySelector('.s-out').innerHTML = msg('ok', 'Synchronisation arrêtée et copie du serveur effacée.');
        }));
      }
    }));
  }

  function ecranSecours(id) {
    const liste = comptes();
    root().innerHTML = `<section class="auth">
      <h1>Mot de passe oublié</h1>
      <p class="lead">Saisissez la clé de secours reçue à la création du compte, puis choisissez un nouveau mot de passe.</p>
      <form class="panel form" id="fRec" novalidate>
        <div id="sMsg"></div>
        <div class="field"><label for="sAcc">Compte</label><div class="inp"><select id="sAcc">${liste.map((c) => `<option value="${esc(c.id)}" ${c.id === id ? 'selected' : ''}>${esc(c.nom)}</option>`).join('')}</select></div></div>
        <div class="field"><label for="sKey">Clé de secours</label><div class="inp"><input id="sKey" type="text" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-…"></div></div>
        ${champMdp('sPw', 'Nouveau mot de passe', 'new-password')}
        ${jauge('sPw')}
        <button type="submit" class="btn">Récupérer mon compte</button>
        <div class="links"><button type="button" id="sBack">← Retour</button></div>
        <p class="note">Sans clé de secours, les données de ce compte ne peuvent pas être récupérées : c'est ce qui garantit que personne d'autre ne peut les lire.</p>
      </form></section>`;
    const f = document.getElementById('fRec');
    brancherVoir(f);
    const sel = f.querySelector('#sAcc');
    const eval_ = brancherJauge(f, 'sPw', () => (liste.find((c) => c.id === sel.value) || {}).nom);
    f.querySelector('#sBack').addEventListener('click', () => ecranConnexion());
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = f.querySelector('#sMsg');
      if (!eval_().ok) return out.innerHTML = msg('err', 'Le nouveau mot de passe n\'est pas assez fort.');
      occupe(f, true);
      const res = await viaSecours(sel.value, f.querySelector('#sKey').value, f.querySelector('#sPw').value);
      occupe(f, false);
      if (res.ok) return demarrer();
      out.innerHTML = msg('err', res.bloque ? `Trop de tentatives. Réessayez dans ${dureeFr(res.bloque)}.` : 'Clé de secours incorrecte.');
    });
  }

  // ---------------------------------------------------------------------------
  // Démarrage de l'appli après connexion
  // ---------------------------------------------------------------------------
  let modulesCharges = false;
  async function chargerModules() {
    for (const s of document.querySelectorAll('script[data-horus-module]')) {
      await new Promise((res) => {
        const n = document.createElement('script');
        const src = s.getAttribute('src');
        if (src) { n.src = src; n.onload = res; n.onerror = res; } else n.textContent = s.textContent;
        document.body.appendChild(n);
        if (!src) res();
      });
    }
    modulesCharges = true;
  }

  async function demarrer() {
    document.body.classList.remove('horus-locked');
    derniereActivite = Date.now();
    boutonCompte();
    root().innerHTML = '';
    if (SYNC_ON && syncEtat(session.id)) {
      root().innerHTML = '<p class="pw-info" style="text-align:center;margin-top:18vh">🔄 Synchronisation avec vos autres appareils…</p>';
      await Promise.race([synchroniser().catch(() => { /* hors ligne : on continue */ }), new Promise((ok) => setTimeout(ok, 6000))]);
      root().innerHTML = '';
    }
    await chargerModules();
    const H = window.Horus;
    if (!H) return;
    H.ROUTES.compte = vueCompte;
    H.render();
    bandeauAlerte();
  }

  // Bouton du compte en haut à droite, avec un menu : Mon compte, Changer de compte, Se déconnecter
  function boutonCompte() {
    if (document.querySelector('.acct-wrap')) return;
    const w = document.createElement('div');
    w.className = 'acct-wrap';
    w.innerHTML = `<button type="button" class="acct-btn" data-route="compte" aria-haspopup="menu" aria-expanded="false" title="Mon compte">
        <span class="avatar">${initiale(session.nom)}</span><span>${esc(session.nom)}</span><span class="caret" aria-hidden="true">▾</span></button>
      <div class="acct-menu" role="menu" hidden>
        <a role="menuitem" href="#compte">🛡️ Mon compte et sécurité</a>
        <button type="button" role="menuitem" data-menu="changer">🔄 Changer de compte</button>
        <button type="button" role="menuitem" data-menu="logout">↪ Se déconnecter</button>
      </div>`;
    const btn = w.querySelector('.acct-btn'), menu = w.querySelector('.acct-menu');
    const ouvrir = (on) => { menu.hidden = !on; btn.setAttribute('aria-expanded', on); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); ouvrir(menu.hidden); });
    menu.addEventListener('click', (e) => {
      const act = e.target.closest('[data-menu]');
      ouvrir(false);
      if (act && act.dataset.menu === 'changer') changerDeCompte();
      if (act && act.dataset.menu === 'logout') verrouiller('Vous êtes déconnecté.', 'deconnexion');
    });
    document.addEventListener('click', (e) => { if (!w.contains(e.target)) ouvrir(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { ouvrir(false); btn.focus(); } });
    const bar = document.querySelector('.topbar');
    const inst = document.getElementById('installBtn');
    if (bar) bar.insertBefore(w, inst && inst.parentNode === bar ? inst : null);
  }
  // Ferme la session en cours (données enregistrées et synchro envoyée) et rouvre la liste des comptes
  function changerDeCompte() {
    try { sessionStorage.setItem(SEC + 'choisir', '1'); } catch (e) { /* ignoré */ }
    return verrouiller('', 'changement');
  }

  function bandeauAlerte() {
    const n = (session.alertes || []).length;
    if (!n) return;
    const d = document.createElement('div');
    d.className = 'sec-banner';
    d.innerHTML = `<div class="sec-msg err" role="alert"><span>🛡️ L'agent de sécurité a détecté <strong>${n} tentative${n > 1 ? 's' : ''} de connexion échouée${n > 1 ? 's' : ''}</strong> depuis votre dernière visite (la dernière le ${dateFr(session.alertes[n - 1])}). Si ce n'était pas vous, changez votre mot de passe.</span>
      <span><a href="#compte">Voir le détail</a> · <button type="button" class="linkbtn">Fermer</button></span></div>`;
    d.querySelector('button').addEventListener('click', () => d.remove());
    d.querySelector('a').addEventListener('click', () => d.remove());
    root().parentNode.insertBefore(d, root());
  }

  // ---------------------------------------------------------------------------
  // Page « Mon compte et sécurité » : bilan de l'agent, réglages, journal
  // ---------------------------------------------------------------------------
  const LIBELLES = {
    creation: 'Compte créé', connexion: 'Connexion réussie', changement: 'Déconnexion pour changer de compte', echec: 'Tentative de connexion échouée', deconnexion: 'Déconnexion',
    verrou: 'Verrouillage automatique (inactivité)', mdp: 'Mot de passe modifié', secours: 'Connexion avec la clé de secours',
    'secours-ok': 'Clé de secours mise en lieu sûr', 'secours-new': 'Nouvelle clé de secours générée', reglage: 'Réglage de sécurité modifié',
    'echec-verif': 'Mot de passe incorrect lors d\'une vérification', export: 'Compte exporté vers un fichier',
    'sync-on': 'Synchronisation entre appareils activée', 'sync-off': 'Synchronisation arrêtée', 'sync-appareil': 'Code d\'ajout d\'appareil affiché'
  };

  function bilan() {
    const r = rec(session.id), v = session.vault;
    const jours = (Date.now() - r.mdpChange) / 86400000;
    const echecs30 = v.journal.filter((e) => (e.type === 'echec' || e.type === 'echec-verif') && Date.now() - e.t < 30 * 86400000).length;
    const checks = [
      { ok: r.mdpScore >= 3, poids: 30, titre: 'Mot de passe fort', detail: r.mdpScore >= 3 ? 'Validé par l\'agent à sa création.' : 'Votre mot de passe est trop faible : changez-le.' },
      { ok: v.secoursConfirme, poids: 25, titre: 'Clé de secours en lieu sûr', detail: v.secoursConfirme ? 'Vous pourrez récupérer vos données en cas d\'oubli.' : 'Sans elle, un oubli du mot de passe fait perdre vos données. Générez-en une nouvelle.' },
      { ok: r.reglages.verrouMin <= 15, poids: 20, titre: 'Verrouillage automatique', detail: `Après ${r.reglages.verrouMin} min d'inactivité.` + (r.reglages.verrouMin > 15 ? ' Conseillé : 15 min ou moins.' : '') },
      { ok: echecs30 === 0, poids: 15, titre: 'Aucune tentative suspecte', detail: echecs30 ? `${echecs30} échec${echecs30 > 1 ? 's' : ''} de mot de passe ces 30 derniers jours.` : 'Aucun échec de connexion ces 30 derniers jours.' },
      { ok: jours < 365, poids: 10, titre: 'Mot de passe récent', detail: (jours < 1 ? 'Défini aujourd\'hui.' : `Défini il y a ${Math.floor(jours)} jour${Math.floor(jours) > 1 ? 's' : ''}.`) + (jours >= 365 ? ' Pensez à le renouveler.' : '') }
    ];
    const score = checks.reduce((s, c) => s + (c.ok ? c.poids : 0), 0);
    return { checks, score, r };
  }

  function vueCompte(el) {
    const { checks, score, r } = bilan();
    const couleur = score >= 80 ? 'var(--good)' : score >= 50 ? 'var(--accent)' : 'var(--bad)';
    const precedente = session.precedente ? `Connexion précédente : ${dateFr(session.precedente)}.` : '';
    el.innerHTML = `
      <h1>Mon compte</h1>
      <p class="lead">${esc(session.nom)} · compte créé le ${new Date(r.cree).toLocaleDateString('fr-FR')}. ${precedente}</p>
      <div class="sec-grid">
        <section class="panel">
          <h2 class="section-title" style="margin-top:0">🛡️ Agent de sécurité</h2>
          <div class="sec-score">
            <div class="sec-ring" style="--v:${score};--c:${couleur}"><b>${score}</b></div>
            <div><strong>${score >= 80 ? 'Votre compte est bien protégé.' : score >= 50 ? 'Quelques points à améliorer.' : 'Votre compte est vulnérable.'}</strong>
            <div class="pw-info">Score de protection sur 100, recalculé à chaque visite.</div></div>
          </div>
          <ul class="sec-checks">${checks.map((c) => `<li><span class="st">${c.ok ? '✅' : '⚠️'}</span><span>${c.titre}<small>${esc(c.detail)}</small></span></li>`).join('')}</ul>
        </section>
        <section class="panel">
          <h2 class="section-title" style="margin-top:0">Réglages</h2>
          <div class="field"><label>Verrouiller après une inactivité de</label>
            <div class="seg" id="verrouSeg">${[5, 10, 15, 30, 60].map((m) => `<button type="button" data-m="${m}" class="${r.reglages.verrouMin === m ? 'on' : ''}">${m} min</button>`).join('')}</div></div>
          <p class="pw-info">Ce délai compte aussi quand l'appli est en arrière-plan. Vous devrez ensuite ressaisir votre mot de passe.</p>
          <div class="sec-actions">
            <button type="button" class="btn" data-act="mdp">Changer le mot de passe</button>
            <button type="button" class="btn ghost" data-act="secours">Nouvelle clé de secours</button>
            <button type="button" class="btn ghost" data-act="export">Exporter mon compte</button>
            <button type="button" class="btn ghost" data-act="changer">Changer de compte</button>
            <button type="button" class="btn ghost" data-act="logout">Se déconnecter</button>
          </div>
          <p class="pw-info">« Exporter mon compte » crée un fichier chiffré : une copie de sauvegarde, ou un autre moyen d'ouvrir votre compte sur un autre appareil.</p>
          <div id="secZone"></div>
        </section>
        <section class="panel">
          <h2 class="section-title" style="margin-top:0">🔄 Synchronisation entre appareils</h2>
          <div id="syncZone"></div>
        </section>
        <section class="panel">
          <h2 class="section-title" style="margin-top:0">Journal de sécurité</h2>
          <ul class="journal">${session.vault.journal.slice(0, 60).map((e) => `<li><time>${dateFr(e.t)}</time><span class="${e.type.startsWith('echec') ? 'bad' : ''}">${esc(LIBELLES[e.type] || e.type)}${e.detail ? ` <span class="pw-info">— ${esc(e.detail)}</span>` : ''}</span></li>`).join('') || '<li>Aucun évènement.</li>'}</ul>
        </section>
        <section class="panel">
          <h2 class="section-title" style="margin-top:0">Comment vos données sont protégées</h2>
          <ul class="pw-info" style="font-size:.9rem;padding-left:18px;margin:0">
            <li>Vos données Horus sont chiffrées (AES-256) sur cet appareil. Votre mot de passe n'est jamais enregistré ni envoyé.</li>
            <li>Après ${ESSAIS_AVANT_BLOCAGE} erreurs de mot de passe, le compte est bloqué 30 s, puis de plus en plus longtemps.</li>
            <li>Chaque compte de l'appareil a son propre coffre : un autre utilisateur ne voit pas vos chiffres.</li>
            <li>${SYNC_ON ? 'Avec la synchronisation, seul le coffre chiffré est envoyé au serveur : il ne peut lire ni vos chiffres ni votre mot de passe.' : 'Les comptes ne sont pas synchronisés entre vos appareils : utilisez « Exporter mon compte » pour l\'ouvrir sur un autre appareil.'}</li>
          </ul>
          <div class="sec-actions"><button type="button" class="btn danger" data-act="suppr">Supprimer ce compte</button></div>
        </section>
      </div>`;
    const zone = el.querySelector('#secZone');
    panneauSync(el.querySelector('#syncZone'));
    el.querySelectorAll('#verrouSeg button').forEach((b) => b.addEventListener('click', () => {
      const r2 = rec(session.id); r2.reglages.verrouMin = +b.dataset.m; r2.reglagesChange = Date.now(); saveRec(r2);
      journal('reglage', `Verrouillage automatique : ${b.dataset.m} min`);
      vueCompte(el);
    }));
    el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'logout') return verrouiller('Vous êtes déconnecté.', 'deconnexion');
      if (act === 'changer') return changerDeCompte();
      if (act === 'mdp') return formMdp(zone, el);
      if (act === 'secours') return formNouvelleCle(zone);
      if (act === 'suppr') return formSuppression(zone);
      if (act === 'export') return exporter().then(() => { zone.innerHTML = msg('ok', 'Fichier de compte téléchargé. Sur l\'autre appareil, à l\'écran de connexion : « Se connecter » ou « Mon compte est sur un autre appareil ».'); });
    }));
  }

  function formMdp(zone, el) {
    zone.innerHTML = `<form class="form" id="fPw" novalidate style="margin-top:16px">
      <div id="pMsg"></div>
      ${champMdp('pOld', 'Mot de passe actuel', 'current-password')}
      ${champMdp('pNew', 'Nouveau mot de passe', 'new-password')}
      ${jauge('pNew')}
      ${champMdp('pNew2', 'Confirmez le nouveau mot de passe', 'new-password')}
      <button type="submit" class="btn">Enregistrer</button></form>`;
    const f = zone.querySelector('#fPw');
    brancherVoir(f);
    const eval_ = brancherJauge(f, 'pNew', () => session.nom);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = f.querySelector('#pMsg');
      const old = f.querySelector('#pOld').value, nw = f.querySelector('#pNew').value;
      if (!eval_().ok) return out.innerHTML = msg('err', 'Le nouveau mot de passe n\'est pas assez fort.');
      if (nw !== f.querySelector('#pNew2').value) return out.innerHTML = msg('err', 'Les deux mots de passe ne sont pas identiques.');
      if (norm(nw) === norm(old)) return out.innerHTML = msg('err', 'Choisissez un mot de passe différent de l\'actuel.');
      occupe(f, true);
      if (!(await verifierMdp(old))) { occupe(f, false); return out.innerHTML = msg('err', 'Mot de passe actuel incorrect.'); }
      const r = rec(session.id);
      r.mdp = await wrap(session.dek, norm(nw), ITER, session.id);
      r.mdpChange = Date.now(); r.mdpScore = evaluer(nw, session.nom).score;
      saveRec(r);
      journal('mdp');
      vueCompte(el);
      el.querySelector('#secZone').innerHTML = msg('ok', 'Mot de passe modifié. ✓');
    });
  }

  function formNouvelleCle(zone) {
    zone.innerHTML = `<form class="form" id="fKey" novalidate style="margin-top:16px">
      <p class="pw-info">L'ancienne clé de secours ne fonctionnera plus. Confirmez avec votre mot de passe.</p>
      <div id="kMsg"></div>${champMdp('kPw', 'Mot de passe', 'current-password')}
      <button type="submit" class="btn">Générer une nouvelle clé</button></form>`;
    const f = zone.querySelector('#fKey');
    brancherVoir(f);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      occupe(f, true);
      if (!(await verifierMdp(f.querySelector('#kPw').value))) { occupe(f, false); return f.querySelector('#kMsg').innerHTML = msg('err', 'Mot de passe incorrect.'); }
      const cle = cleSecours();
      const r = rec(session.id);
      r.secours = await wrap(session.dek, cle.replace(/-/g, ''), ITER_SECOURS, session.id);
      r.secoursChange = Date.now();
      saveRec(r);
      session.vault.secoursConfirme = false;
      journal('secours-new');
      const box = document.createElement('div'); box.style.marginTop = '16px';
      zone.innerHTML = ''; zone.appendChild(box);
      ecranCleSecours(cle, false, box);
    });
  }

  function formSuppression(zone) {
    zone.innerHTML = `<form class="form" id="fDel" novalidate style="margin-top:16px">
      ${msg('err', 'Toutes les données de ce compte (patrimoine, budget, objectifs, scanneur…) seront effacées de cet appareil. Exportez-les avant si besoin.' + (syncEtat(session.id) ? ' Vos autres appareils synchronisés gardent ce compte.' : ''))}
      <div id="dMsg"></div>${champMdp('dPw', 'Mot de passe pour confirmer', 'current-password')}
      <button type="submit" class="btn danger">Supprimer définitivement</button></form>`;
    const f = zone.querySelector('#fDel');
    brancherVoir(f);
    zone.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      occupe(f, true);
      if (!(await verifierMdp(f.querySelector('#dPw').value))) { occupe(f, false); return f.querySelector('#dMsg').innerHTML = msg('err', 'Mot de passe incorrect.'); }
      const id = session.id;
      clearTimeout(saveTimer); session = null;
      rdel(SEC + 'compte:' + id);
      rdel(SEC + 'sync:' + id);
      rset(SEC + 'comptes', comptes().filter((c) => c.id !== id));
      if (rget(SEC + 'dernier') === id) rdel(SEC + 'dernier');
      try { sessionStorage.setItem(SEC + 'message', 'Le compte a été supprimé de cet appareil.'); } catch (err) { /* ignoré */ }
      location.hash = ''; location.reload();
    });
  }

  // ---------------------------------------------------------------------------
  // Installation (PWA) tant que l'appli n'est pas chargée
  // ---------------------------------------------------------------------------
  let promptInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    if (modulesCharges) return; // app.js s'en charge
    e.preventDefault(); promptInstall = e;
    const b = document.getElementById('installBtn'); if (b) b.hidden = false;
  });
  document.addEventListener('click', async (e) => {
    if (e.target && e.target.id === 'installBtn' && promptInstall) {
      const p = promptInstall; promptInstall = null;
      p.prompt(); try { await p.userChoice; } catch (err) { /* ignoré */ }
      e.target.hidden = true;
    }
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* hors PWA */ });
  }

  // ---------------------------------------------------------------------------
  // Lancement
  // ---------------------------------------------------------------------------
  function lancer() {
    if (!LS || !window.crypto || !crypto.subtle) {
      // Sans stockage ni chiffrement (aperçu, navigateur ancien, page non HTTPS) : pas de compte possible
      const d = document.createElement('div'); d.className = 'sec-banner';
      d.innerHTML = msg('info', !LS ? 'Mode aperçu : les comptes et l\'enregistrement sont indisponibles ici. Rien ne sera conservé.'
        : 'Les comptes sécurisés demandent une connexion HTTPS. Rien ne sera conservé dans ce mode.');
      document.getElementById('app').before(d);
      chargerModules().then(() => { if (window.Horus) window.Horus.render(); });
      return;
    }
    intercepter();
    surveillerInactivite();
    document.body.classList.add('horus-locked');
    if (SYNC_ON) {
      setInterval(() => { if (session && document.visibilityState === 'visible') synchroniser().catch(() => { /* réessai */ }); }, 60000);
      window.addEventListener('online', () => { if (session) synchroniser().catch(() => { /* réessai */ }); });
    }
    let rep = null;
    try { rep = JSON.parse(sessionStorage.getItem(SEC + 'reprise')); sessionStorage.removeItem(SEC + 'reprise'); } catch (e) { rep = null; }
    if (rep && Date.now() - rep.t < 20000 && rec(rep.id)) {
      reprendre(rep).catch(() => { session = null; document.body.classList.add('horus-locked'); ecranConnexion(); });
      return;
    }
    const lien = /^#lier=([A-Za-z0-9-]+)$/.exec(location.hash);
    if (lien) {
      history.replaceState(null, '', location.pathname + location.search);
      return ecranImport('Code de synchronisation reçu. Appuyez sur « Récupérer mon compte ».', lien[1]);
    }
    ecranConnexion(messageInitial);
  }
  window.HorusCompte = { evaluer, tempsCasse, verrouiller: () => verrouiller('Vous êtes déconnecté.', 'deconnexion') };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancer); else lancer();
})();
