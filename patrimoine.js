/* Horus — brique « Ma situation » : patrimoine, budget et objectifs.
 * Les données sont enregistrées uniquement sur cet appareil (localStorage).
 * Ce module s'appuie sur les utilitaires exposés par app.js (window.Horus).
 */
(function () {
  'use strict';
  const H = window.Horus;
  if (!H) return;
  const { store, eur, pct, compact, css, esc, alpha, baseOptions, makeChart, setText, kpi } = H;

  // ---------------------------------------------------------------------------
  // Référentiels
  // ---------------------------------------------------------------------------
  // Familles d'actifs (une couleur par famille dans les graphiques)
  const FAMILLES = {
    matelas: { label: 'Matelas de sécurité', color: '--accent' },
    epargne: { label: 'Épargne disponible', color: '--s1' },
    financier: { label: 'Bourse et assurance vie', color: '--s2' },
    immo: { label: 'Immobilier', color: '--s4' },
    crypto: { label: 'Crypto-actifs', color: '--s3' },
    autre: { label: 'Autres biens', color: '--muted' }
  };
  const TYPES_ACTIF = [
    { value: 'matelas', label: 'Matelas de sécurité', famille: 'matelas' },
    { value: 'livret', label: 'Livret (A, LDDS, LEP…)', famille: 'epargne' },
    { value: 'compte', label: 'Compte courant', famille: 'epargne' },
    { value: 'pel', label: 'PEL / CEL / compte à terme', famille: 'epargne' },
    { value: 'pea', label: 'PEA', famille: 'financier' },
    { value: 'av', label: 'Assurance vie', famille: 'financier' },
    { value: 'cto', label: 'Compte-titres (CTO)', famille: 'financier' },
    { value: 'per', label: 'PER (épargne retraite)', famille: 'financier' },
    { value: 'epargne_sal', label: 'Épargne salariale (PEE, PERCO)', famille: 'financier' },
    { value: 'rp', label: 'Résidence principale', famille: 'immo' },
    { value: 'locatif', label: 'Immobilier locatif', famille: 'immo' },
    { value: 'scpi', label: 'SCPI', famille: 'immo' },
    { value: 'crypto', label: 'Crypto-actifs', famille: 'crypto' },
    { value: 'autre', label: 'Autre (véhicule, or, objets…)', famille: 'autre' }
  ];
  const famille = (type) => (TYPES_ACTIF.find((t) => t.value === type) || { famille: 'autre' }).famille;

  const TYPES_DETTE = [
    { value: 'immo', label: 'Crédit immobilier' },
    { value: 'conso', label: 'Crédit à la consommation' },
    { value: 'auto', label: 'Crédit auto / LOA' },
    { value: 'etudiant', label: 'Prêt étudiant' },
    { value: 'autre', label: 'Autre dette' }
  ];

  // Catégories de dépenses, rangées en « besoins » ou « envies » (règle 50/30/20)
  const CATS_DEPENSE = [
    { value: 'logement', label: 'Logement (loyer, charges, énergie)', nature: 'besoin' },
    { value: 'alimentation', label: 'Alimentation', nature: 'besoin' },
    { value: 'transport', label: 'Transport', nature: 'besoin' },
    { value: 'sante', label: 'Santé et assurances', nature: 'besoin' },
    { value: 'enfants', label: 'Enfants et éducation', nature: 'besoin' },
    { value: 'impots', label: 'Impôts', nature: 'besoin' },
    { value: 'abonnements', label: 'Abonnements (téléphone, internet, streaming)', nature: 'envie' },
    { value: 'loisirs', label: 'Loisirs et sorties', nature: 'envie' },
    { value: 'shopping', label: 'Shopping', nature: 'envie' },
    { value: 'vacances', label: 'Vacances', nature: 'envie' },
    { value: 'autre', label: 'Autres', nature: 'envie' }
  ];
  const catLabel = (v) => (CATS_DEPENSE.find((c) => c.value === v) || { label: 'Autres' }).label.replace(/ \(.*\)$/, '');
  const catNature = (v) => (CATS_DEPENSE.find((c) => c.value === v) || { nature: 'envie' }).nature;

  // Sources possibles pour le « déjà réuni » d'un objectif
  const SOURCES_OBJ = [
    { value: 'manuel', label: 'Je saisis le montant' },
    { value: 'matelas', label: 'Mon matelas de sécurité' },
    { value: 'epargne', label: 'Mon épargne disponible' },
    { value: 'financier', label: 'Ma bourse et assurance vie' },
    { value: 'crypto', label: 'Mes crypto-actifs' },
    { value: 'net', label: 'Mon patrimoine net' }
  ];
  // Rendement annuel proposé par défaut selon l'endroit où l'argent est placé (hypothèses prudentes, modifiables)
  const RENDEMENT_DEFAUT = { manuel: 0, matelas: 1.5, epargne: 1.5, financier: 5, crypto: 0, net: 3 };
  const rendementDefaut = (source) => RENDEMENT_DEFAUT[source || 'manuel'] ?? 0;

  // ---------------------------------------------------------------------------
  // Données
  // ---------------------------------------------------------------------------
  const KEY = 'situation';
  const uid = () => Math.random().toString(36).slice(2, 10);
  const vide = () => ({ actifs: [], dettes: [], revenus: [], depenses: [], objectifs: [], historique: {} });
  function load() {
    const d = store.get(KEY);
    if (!d || typeof d !== 'object') return vide();
    const v = vide();
    Object.keys(v).forEach((k) => { if (d[k] !== undefined) v[k] = d[k]; });
    // Objectifs créés avant l'ajout du rendement : on propose le rendement par défaut de leur source
    v.objectifs.forEach((o) => { if (o.rendement === undefined) o.rendement = rendementDefaut(o.source); });
    return v;
  }
  let data = load();
  const moisCourant = () => new Date().toISOString().slice(0, 7);

  function save() {
    // Un point d'historique par mois : la dernière valeur saisie du mois est conservée
    const t = totaux();
    if (data.actifs.length || data.dettes.length) data.historique[moisCourant()] = { actifs: Math.round(t.actifs), dettes: Math.round(t.dettes) };
    store.set(KEY, data);
  }

  const num = (v) => { const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const sum = (arr, f) => arr.reduce((s, x) => s + num(f(x)), 0);

  function totaux() {
    const parFamille = {};
    Object.keys(FAMILLES).forEach((k) => { parFamille[k] = 0; });
    data.actifs.forEach((a) => { parFamille[famille(a.type)] += num(a.montant); });
    const actifs = sum(data.actifs, (a) => a.montant);
    const dettes = sum(data.dettes, (d) => d.restant);
    const mensualites = sum(data.dettes, (d) => d.mensualite);
    const revenus = sum(data.revenus, (r) => r.montant);
    const depensesSaisies = sum(data.depenses, (d) => d.montant);
    const depenses = depensesSaisies + mensualites;
    return { parFamille, actifs, dettes, net: actifs - dettes, mensualites, revenus, depensesSaisies, depenses, epargne: revenus - depenses };
  }

  function exemple() {
    return {
      actifs: [
        { id: uid(), nom: 'Livret A', type: 'matelas', montant: 9000 },
        { id: uid(), nom: 'Compte courant', type: 'compte', montant: 2500 },
        { id: uid(), nom: 'LDDS', type: 'livret', montant: 4000 },
        { id: uid(), nom: 'PEA (ETF monde)', type: 'pea', montant: 18000 },
        { id: uid(), nom: 'Assurance vie', type: 'av', montant: 25000 },
        { id: uid(), nom: 'Appartement', type: 'rp', montant: 240000 },
        { id: uid(), nom: 'Bitcoin', type: 'crypto', montant: 3000 }
      ],
      dettes: [{ id: uid(), nom: 'Prêt de l\'appartement', type: 'immo', restant: 165000, mensualite: 980 }],
      revenus: [{ id: uid(), nom: 'Salaires nets', montant: 4200 }, { id: uid(), nom: 'Autres revenus', montant: 150 }],
      depenses: [
        { id: uid(), nom: 'Charges et énergie', categorie: 'logement', montant: 260 },
        { id: uid(), nom: 'Courses', categorie: 'alimentation', montant: 600 },
        { id: uid(), nom: 'Voiture et transports', categorie: 'transport', montant: 280 },
        { id: uid(), nom: 'Mutuelle et assurances', categorie: 'sante', montant: 140 },
        { id: uid(), nom: 'Impôt sur le revenu', categorie: 'impots', montant: 250 },
        { id: uid(), nom: 'Téléphone, internet, streaming', categorie: 'abonnements', montant: 75 },
        { id: uid(), nom: 'Restaurants et sorties', categorie: 'loisirs', montant: 250 },
        { id: uid(), nom: 'Vacances (lissées)', categorie: 'vacances', montant: 200 },
        { id: uid(), nom: 'Divers', categorie: 'autre', montant: 180 }
      ],
      objectifs: [
        { id: uid(), nom: 'Matelas de sécurité de 6 mois', cible: 18000, source: 'matelas', actuel: 0, echeance: decalerMois(12), mensuel: 300, rendement: 1.5 },
        { id: uid(), nom: 'Voyage au Japon', cible: 6000, source: 'manuel', actuel: 1500, echeance: decalerMois(18), mensuel: 250, rendement: 0 },
        { id: uid(), nom: 'Retraite : 300 000 € investis', cible: 300000, source: 'financier', actuel: 0, echeance: decalerMois(12 * 25), mensuel: 500, rendement: 5 }
      ],
      historique: {}
    };
  }
  function decalerMois(n) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n);
    return d.toISOString().slice(0, 7);
  }

  // ---------------------------------------------------------------------------
  // Éditeur de listes (lignes modifiables, enregistrement automatique)
  // ---------------------------------------------------------------------------
  function cellHtml(col, item) {
    const v = item[col.key] !== undefined ? item[col.key] : '';
    const aria = `aria-label="${esc(col.label)}"`;
    if (col.type === 'select') {
      return `<div class="le-cell le-${col.key}"><span class="le-lbl">${esc(col.label)}</span><div class="inp"><select data-k="${col.key}" ${aria}>${col.options.map((o) => `<option value="${o.value}"${String(o.value) === String(v) ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div></div>`;
    }
    if (col.type === 'text') {
      return `<div class="le-cell le-${col.key}"><span class="le-lbl">${esc(col.label)}</span><div class="inp"><input data-k="${col.key}" type="text" value="${esc(v)}" placeholder="${esc(col.placeholder || '')}" ${aria}></div></div>`;
    }
    if (col.type === 'month') {
      return `<div class="le-cell le-${col.key}"><span class="le-lbl">${esc(col.label)}</span><div class="inp"><input data-k="${col.key}" type="month" value="${esc(v)}" placeholder="AAAA-MM" pattern="\\d{4}-\\d{2}" ${aria}></div></div>`;
    }
    return `<div class="le-cell le-${col.key}"><span class="le-lbl">${esc(col.label)}</span><div class="inp"><input data-k="${col.key}" type="number" inputmode="decimal" min="0" step="${col.step || 10}" value="${esc(v)}" ${aria}><span class="unit">${esc(col.unit || '€')}</span></div></div>`;
  }

  /* listEditor : liste modifiable.
   * opts = { el, items (tableau muté en place), cols, nouveau() , onChange(), vide, ajouter, extra(item) } */
  function listEditor(opts) {
    const draw = () => {
      opts.el.innerHTML = (opts.items.length
        ? opts.items.map((it) => `<div class="le-row" data-id="${it.id}">${opts.cols.map((c) => cellHtml(c, it)).join('')}
            <button type="button" class="le-del" title="Supprimer" aria-label="Supprimer cette ligne">✕</button>
            ${opts.extra ? `<div class="le-extra">${opts.extra(it)}</div>` : ''}</div>`).join('')
        : `<p class="le-empty">${esc(opts.vide)}</p>`) +
        `<button type="button" class="le-add">+ ${esc(opts.ajouter)}</button>`;
    };
    draw();
    opts.el.addEventListener('input', (e) => {
      const row = e.target.closest('.le-row'); const k = e.target.dataset.k;
      if (!row || !k) return;
      const it = opts.items.find((x) => x.id === row.dataset.id);
      if (!it) return;
      const col = opts.cols.find((c) => c.key === k);
      it[k] = col && col.type === 'number' ? num(e.target.value) : e.target.value;
      save(); opts.onChange(it, row);
    });
    opts.el.addEventListener('click', (e) => {
      if (e.target.closest('.le-add')) {
        opts.items.push(Object.assign({ id: uid() }, opts.nouveau()));
        save(); draw(); opts.onChange();
        const rows = opts.el.querySelectorAll('.le-row');
        const first = rows[rows.length - 1] && rows[rows.length - 1].querySelector('input');
        if (first) first.focus();
      } else if (e.target.closest('.le-del')) {
        const id = e.target.closest('.le-row').dataset.id;
        const i = opts.items.findIndex((x) => x.id === id);
        if (i >= 0) opts.items.splice(i, 1);
        save(); draw(); opts.onChange();
      }
    });
    return { draw };
  }

  const doughnutOpts = () => ({
    responsive: true, maintainAspectRatio: false, cutout: '62%',
    plugins: {
      legend: { position: 'bottom', labels: { color: css('--muted'), usePointStyle: true, boxWidth: 8, padding: 12 } },
      tooltip: { callbacks: { label: (ctx) => {
        const tot = ctx.dataset.data.reduce((s, x) => s + x, 0);
        return ' ' + ctx.label + ' : ' + eur(ctx.parsed) + (tot > 0 ? ' (' + pct(ctx.parsed / tot) + ')' : '');
      } } }
    }
  });

  function emptyBanner() {
    if (data.actifs.length || data.dettes.length || data.revenus.length || data.depenses.length || data.objectifs.length) return '';
    return `<div class="panel start"><p><strong>Vous partez de zéro ?</strong> Ajoutez vos comptes ci-dessous, ou chargez un exemple pour découvrir l'outil. Vous pourrez tout effacer ensuite.</p>
      <button type="button" class="btn" id="loadDemo">Charger un exemple</button></div>`;
  }
  function bindEmptyBanner(root) {
    const b = root.querySelector('#loadDemo');
    if (b) b.addEventListener('click', () => { data = exemple(); save(); H.render(); });
  }
  const subnav = (cur) => `<nav class="subnav" aria-label="Ma situation">
      <a href="#patrimoine" class="${cur === 'patrimoine' ? 'on' : ''}">Patrimoine</a>
      <a href="#budget" class="${cur === 'budget' ? 'on' : ''}">Budget</a>
      <a href="#objectifs" class="${cur === 'objectifs' ? 'on' : ''}">Objectifs</a></nav>`;

  // ---------------------------------------------------------------------------
  // Page Patrimoine
  // ---------------------------------------------------------------------------
  function viewPatrimoine(root) {
    root.innerHTML = `${subnav('patrimoine')}<h1>Mon patrimoine</h1>
      <p class="lead">Listez ce que vous possédez et ce que vous devez : Horus calcule votre patrimoine net et suit son évolution mois après mois.</p>
      ${emptyBanner()}
      <div class="kpis">${kpi('p1', 'Patrimoine net', true)}${kpi('p2', 'Total de vos actifs')}${kpi('p3', 'Total de vos dettes')}${kpi('p4', 'Matelas de sécurité')}</div>
      <div class="charts two">
        <div class="panel"><h2>Répartition de vos actifs</h2><div class="chart-box small"><canvas id="pc1"></canvas></div><p class="chart-empty" id="pe1" hidden>Ajoutez un actif pour voir la répartition.</p></div>
        <div class="panel"><h2>Évolution de votre patrimoine net</h2><div class="chart-box small"><canvas id="pc2"></canvas></div><p class="note" id="pn2"></p></div>
      </div>
      <div class="panel le-panel"><h2>Ce que vous possédez</h2><div id="lActifs"></div><p class="le-total">Total des actifs : <strong id="tActifs">—</strong></p></div>
      <div class="panel le-panel"><h2>Ce que vous devez</h2><div id="lDettes"></div><p class="le-total">Capital restant dû : <strong id="tDettes">—</strong> · Mensualités : <strong id="tMens">—</strong></p></div>
      <p class="note" id="pn1"></p>
      ${outilsDonnees()}`;
    bindEmptyBanner(root); bindOutils(root);

    const c1 = makeChart('pc1', { type: 'doughnut', data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderWidth: 0 }] }, options: doughnutOpts() });
    const s1 = css('--s1'), s3 = css('--s3');
    const o2 = baseOptions();
    const c2 = makeChart('pc2', {
      type: 'line',
      data: { labels: [], datasets: [
        { label: 'Patrimoine net', data: [], borderColor: s1, backgroundColor: alpha(s1, .15), fill: true, pointRadius: 3, borderWidth: 2, tension: .2 },
        { label: 'Dettes', data: [], borderColor: s3, borderDash: [5, 4], pointRadius: 2, borderWidth: 1.5, fill: false }
      ] },
      options: o2
    });

    const refresh = () => {
      const t = totaux();
      setText('p1', eur(t.net));
      setText('p2', eur(t.actifs));
      setText('p3', eur(t.dettes), t.dettes > 0 ? 'neg' : '');
      const depMens = t.depenses;
      const moisMatelas = depMens > 0 ? t.parFamille.matelas / depMens : null;
      setText('p4', eur(t.parFamille.matelas) + (moisMatelas !== null ? ' · ' + moisMatelas.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' mois' : ''),
        moisMatelas === null ? '' : moisMatelas >= 3 ? 'pos' : 'neg');
      setText('tActifs', eur(t.actifs)); setText('tDettes', eur(t.dettes)); setText('tMens', eur(t.mensualites) + '/mois');

      const keys = Object.keys(FAMILLES).filter((k) => t.parFamille[k] > 0);
      if (c1) {
        c1.data.labels = keys.map((k) => FAMILLES[k].label);
        c1.data.datasets[0].data = keys.map((k) => t.parFamille[k]);
        c1.data.datasets[0].backgroundColor = keys.map((k) => css(FAMILLES[k].color));
        c1.update();
      }
      document.getElementById('pe1').hidden = keys.length > 0;

      const mois = Object.keys(data.historique).sort();
      const fmtMois = (m) => new Date(m + '-01T12:00:00').toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
      if (c2) {
        c2.data.labels = mois.map(fmtMois);
        c2.data.datasets[0].data = mois.map((m) => data.historique[m].actifs - data.historique[m].dettes);
        c2.data.datasets[1].data = mois.map((m) => data.historique[m].dettes);
        c2.update();
      }
      document.getElementById('pn2').textContent = mois.length < 2
        ? 'Un point est enregistré chaque mois où vous mettez vos montants à jour. Revenez le mois prochain pour voir la courbe se dessiner.'
        : `Depuis ${fmtMois(mois[0])}, votre patrimoine net a évolué de ${eur((data.historique[mois[mois.length - 1]].actifs - data.historique[mois[mois.length - 1]].dettes) - (data.historique[mois[0]].actifs - data.historique[mois[0]].dettes))}.`;

      let conseil;
      if (t.actifs === 0) conseil = 'Commencez par vos comptes bancaires et livrets, puis ajoutez vos placements et vos biens immobiliers (à leur valeur de marché estimée).';
      else if (t.depenses === 0) conseil = `<strong>Matelas de sécurité :</strong> renseignez votre <a href="#budget">budget</a> pour savoir combien de mois de dépenses il couvre.`;
      else if (moisMatelas < 3) conseil = `<strong>Matelas de sécurité :</strong> il couvre ${moisMatelas.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois de dépenses. On recommande en général 3 à 6 mois (${eur(3 * depMens)} à ${eur(6 * depMens)}) sur une épargne disponible à tout moment, comme le Livret A, avant d'investir en bourse ou en crypto.`;
      else conseil = `<strong>Matelas de sécurité :</strong> il couvre ${moisMatelas.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois de dépenses, ce qui est ${moisMatelas > 12 ? 'confortable, peut-être trop : au-delà de 6 à 12 mois, l\'argent qui dort perd du pouvoir d\'achat face à l\'inflation' : 'dans la zone recommandée de 3 à 6 mois'}.`;
      const immo = t.actifs > 0 ? t.parFamille.immo / t.actifs : 0;
      const ratioDette = t.actifs > 0 ? t.dettes / t.actifs : 0;
      document.getElementById('pn1').innerHTML = conseil +
        (t.actifs > 0 ? `<br>L'immobilier représente ${pct(immo)} de vos actifs, et vos dettes ${pct(ratioDette)} de ce que vous possédez.` : '') +
        '<br>Les montants sont ceux que vous saisissez : mettez-les à jour une fois par mois pour un suivi fidèle.';
      document.getElementById('p1').classList.remove('pos', 'neg');
    };

    listEditor({
      el: document.getElementById('lActifs'), items: data.actifs, onChange: refresh,
      cols: [
        { key: 'nom', label: 'Nom', type: 'text', placeholder: 'Ex. Livret A' },
        { key: 'type', label: 'Catégorie', type: 'select', options: TYPES_ACTIF },
        { key: 'montant', label: 'Valeur actuelle', type: 'number', step: 100 }
      ],
      nouveau: () => ({ nom: '', type: data.actifs.length ? 'livret' : 'matelas', montant: 0 }),
      vide: 'Aucun actif pour l\'instant.', ajouter: 'Ajouter un actif'
    });
    listEditor({
      el: document.getElementById('lDettes'), items: data.dettes, onChange: refresh,
      cols: [
        { key: 'nom', label: 'Nom', type: 'text', placeholder: 'Ex. Prêt immobilier' },
        { key: 'type', label: 'Type', type: 'select', options: TYPES_DETTE },
        { key: 'restant', label: 'Capital restant dû', type: 'number', step: 100 },
        { key: 'mensualite', label: 'Mensualité', type: 'number', unit: '€/mois', step: 10 }
      ],
      nouveau: () => ({ nom: '', type: 'immo', restant: 0, mensualite: 0 }),
      vide: 'Aucune dette : bravo, ou ajoutez vos crédits en cours.', ajouter: 'Ajouter un crédit ou une dette'
    });
    refresh();
  }

  // ---------------------------------------------------------------------------
  // Page Budget
  // ---------------------------------------------------------------------------
  function viewBudget(root) {
    root.innerHTML = `${subnav('budget')}<h1>Mon budget</h1>
      <p class="lead">Indiquez vos revenus et vos dépenses mensuelles : vous voyez où part votre argent et combien vous pouvez épargner chaque mois.</p>
      ${emptyBanner()}
      <div class="kpis">${kpi('b1', 'Capacité d\'épargne', true)}${kpi('b2', 'Revenus mensuels')}${kpi('b3', 'Dépenses mensuelles')}${kpi('b4', 'Taux d\'épargne')}</div>
      <div class="charts two">
        <div class="panel"><h2>Où part votre argent chaque mois</h2><div class="chart-box"><canvas id="bc1"></canvas></div><p class="chart-empty" id="be1" hidden>Ajoutez une dépense pour voir le graphique.</p></div>
        <div class="panel"><h2>Votre budget face à la règle 50/30/20</h2><div class="chart-box small"><canvas id="bc2"></canvas></div><p class="note" id="bn2"></p></div>
      </div>
      <div class="panel le-panel"><h2>Vos revenus (par mois, nets)</h2><div id="lRevenus"></div><p class="le-total">Total : <strong id="tRev">—</strong></p></div>
      <div class="panel le-panel"><h2>Vos dépenses (par mois)</h2>
        <p class="le-hint">Pour une dépense annuelle (taxe foncière, assurance auto, vacances), divisez-la par 12. Vos mensualités de crédit sont reprises automatiquement depuis la page <a href="#patrimoine">Patrimoine</a> : inutile de les saisir ici.</p>
        <div id="lDepenses"></div><p class="le-total">Dépenses saisies : <strong id="tDep">—</strong> · Crédits : <strong id="tCred">—</strong></p></div>
      <p class="note" id="bn1"></p>
      ${outilsDonnees()}`;
    bindEmptyBanner(root); bindOutils(root);

    const s1 = css('--s1'), s2 = css('--s2'), s3 = css('--s3'), s4 = css('--s4');
    const o1 = baseOptions({ indexAxis: 'y', interaction: { mode: 'nearest', intersect: true } });
    o1.plugins.legend = { display: false };
    o1.plugins.tooltip = { callbacks: { label: (ctx) => ' ' + eur(ctx.parsed.x) + ' par mois' } };
    o1.scales = {
      x: { grid: { color: css('--border') }, border: { display: false }, ticks: { color: css('--muted'), callback: (v) => compact(v) } },
      y: { grid: { display: false }, ticks: { color: css('--text') } }
    };
    const c1 = makeChart('bc1', { type: 'bar', data: { labels: [], datasets: [{ label: 'Dépenses', data: [], backgroundColor: [], borderRadius: 4 }] }, options: o1 });

    const o2 = baseOptions({ indexAxis: 'y' });
    o2.scales = {
      x: { stacked: true, max: 100, grid: { color: css('--border') }, border: { display: false }, ticks: { color: css('--muted'), callback: (v) => v + ' %' } },
      y: { stacked: true, grid: { display: false }, ticks: { color: css('--text') } }
    };
    o2.plugins.tooltip = { callbacks: { label: (ctx) => ' ' + ctx.dataset.label + ' : ' + ctx.parsed.x.toLocaleString('fr-FR', { maximumFractionDigits: 0 }) + ' %' } };
    const c2 = makeChart('bc2', {
      type: 'bar',
      data: { labels: ['Votre budget', 'Repère 50/30/20'], datasets: [
        { label: 'Besoins', data: [], backgroundColor: s1, borderRadius: 2 },
        { label: 'Envies', data: [], backgroundColor: s4, borderRadius: 2 },
        { label: 'Épargne', data: [], backgroundColor: s2, borderRadius: 2 },
        { label: 'Dépassement', data: [], backgroundColor: s3, borderRadius: 2 }
      ] },
      options: o2
    });

    const refresh = () => {
      const t = totaux();
      setText('b1', (t.epargne >= 0 ? '+' : '') + eur(t.epargne) + '/mois');
      document.getElementById('b1').classList.remove('pos', 'neg');
      setText('b2', eur(t.revenus));
      setText('b3', eur(t.depenses));
      const taux = t.revenus > 0 ? t.epargne / t.revenus : NaN;
      setText('b4', pct(taux), !isFinite(taux) ? '' : taux >= 0.1 ? 'pos' : 'neg');
      setText('tRev', eur(t.revenus) + '/mois'); setText('tDep', eur(t.depensesSaisies) + '/mois'); setText('tCred', eur(t.mensualites) + '/mois');

      // Dépenses par catégorie, de la plus grosse à la plus petite
      const parCat = {};
      data.depenses.forEach((d) => { const c = d.categorie || 'autre'; parCat[c] = (parCat[c] || 0) + num(d.montant); });
      const lignes = Object.keys(parCat).filter((c) => parCat[c] > 0).map((c) => ({ label: catLabel(c), v: parCat[c], nature: catNature(c) }));
      if (t.mensualites > 0) lignes.push({ label: 'Crédits', v: t.mensualites, nature: 'besoin' });
      lignes.sort((a, b) => b.v - a.v);
      if (c1) {
        c1.data.labels = lignes.map((l) => l.label);
        c1.data.datasets[0].data = lignes.map((l) => l.v);
        c1.data.datasets[0].backgroundColor = lignes.map((l) => (l.nature === 'besoin' ? s1 : s4));
        c1.update();
      }
      document.getElementById('be1').hidden = lignes.length > 0;

      // Règle 50/30/20 (en % des revenus)
      const besoins = lignes.filter((l) => l.nature === 'besoin').reduce((s, l) => s + l.v, 0);
      const envies = lignes.filter((l) => l.nature === 'envie').reduce((s, l) => s + l.v, 0);
      const R = t.revenus;
      if (c2) {
        if (R > 0) {
          const pb = besoins / R * 100, pe = envies / R * 100;
          const total = pb + pe;
          const scale = total > 100 ? 100 / total : 1; // si dépenses > revenus, on ramène à 100 % et on montre le dépassement
          const dep = total > 100 ? Math.min(100, (total - 100) * scale) : 0;
          c2.data.datasets[0].data = [pb * scale * (1 - dep / 100), 50];
          c2.data.datasets[1].data = [pe * scale * (1 - dep / 100), 30];
          c2.data.datasets[2].data = [Math.max(0, 100 - total), 20];
          c2.data.datasets[3].data = [dep, 0];
        } else c2.data.datasets.forEach((d, i) => { d.data = [0, [50, 30, 20, 0][i]]; });
        c2.update();
      }
      const bn2 = document.getElementById('bn2');
      if (R > 0) {
        const pb = besoins / R, pe = envies / R, ps = t.epargne / R;
        bn2.innerHTML = `Besoins ${pct(pb)} · Envies ${pct(pe)} · Épargne ${pct(ps)}. ` +
          (pb > 0.5 ? 'Vos dépenses essentielles dépassent 50 % de vos revenus : le logement et les crédits sont souvent les premiers postes à examiner.' :
            ps >= 0.2 ? 'Vous épargnez au moins 20 % de vos revenus, c\'est un très bon rythme.' :
              'Le repère 50/30/20 n\'est pas une règle stricte, mais il aide à repérer un poste trop lourd.');
      } else bn2.textContent = 'Le repère 50/30/20 : 50 % des revenus pour les besoins, 30 % pour les envies, 20 % pour l\'épargne.';

      const endet = R > 0 ? t.mensualites / R : 0;
      document.getElementById('bn1').innerHTML = R === 0 ? 'Ajoutez vos revenus pour calculer votre capacité d\'épargne.' :
        (t.epargne < 0 ? `<strong>Attention :</strong> vos dépenses dépassent vos revenus de ${eur(-t.epargne)} par mois. Repérez dans le graphique les postes que vous pourriez réduire.`
          : `<strong>Capacité d'épargne :</strong> il vous reste ${eur(t.epargne)} par mois, soit ${eur(t.epargne * 12)} par an, à répartir entre votre matelas de sécurité et vos <a href="#objectifs">objectifs</a>.`) +
        (t.mensualites > 0 ? `<br>Taux d'endettement : ${pct(endet)} ${endet <= 0.35 ? '(sous la limite de 35 % appliquée par les banques)' : '(au-dessus de la limite de 35 % appliquée par les banques pour un nouveau prêt)'}.` : '');
    };

    listEditor({
      el: document.getElementById('lRevenus'), items: data.revenus, onChange: refresh,
      cols: [
        { key: 'nom', label: 'Source', type: 'text', placeholder: 'Ex. Salaire net' },
        { key: 'montant', label: 'Montant mensuel', type: 'number', unit: '€/mois', step: 50 }
      ],
      nouveau: () => ({ nom: '', montant: 0 }), vide: 'Aucun revenu saisi.', ajouter: 'Ajouter un revenu'
    });
    listEditor({
      el: document.getElementById('lDepenses'), items: data.depenses, onChange: refresh,
      cols: [
        { key: 'nom', label: 'Dépense', type: 'text', placeholder: 'Ex. Loyer' },
        { key: 'categorie', label: 'Catégorie', type: 'select', options: CATS_DEPENSE },
        { key: 'montant', label: 'Montant mensuel', type: 'number', unit: '€/mois', step: 10 }
      ],
      nouveau: () => ({ nom: '', categorie: 'logement', montant: 0 }), vide: 'Aucune dépense saisie.', ajouter: 'Ajouter une dépense'
    });
    refresh();
  }

  // ---------------------------------------------------------------------------
  // Page Objectifs
  // ---------------------------------------------------------------------------
  function moisEntre(echeance) {
    if (!/^\d{4}-\d{2}$/.test(echeance || '')) return null;
    const [y, m] = echeance.split('-').map(Number);
    const now = new Date();
    return (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth());
  }
  function montantActuel(o, t) {
    if (o.source === 'manuel' || !o.source) return num(o.actuel);
    if (o.source === 'net') return Math.max(0, t.net);
    return t.parFamille[o.source] || 0;
  }
  const fmtDate = (d) => d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  /* Calculs avec rendement composé mensuel : r = (1 + R)^(1/12) − 1.
   * Ce qui est déjà réuni fructifie, chaque versement mensuel aussi (versement en fin de mois). */
  function analyse(o, t) {
    const cible = num(o.cible), actuel = montantActuel(o, t), mensuel = num(o.mensuel);
    const R = Math.max(-0.5, Math.min(0.3, num(o.rendement) / 100));
    const r = Math.pow(1 + R, 1 / 12) - 1;
    const reste = Math.max(0, cible - actuel);
    const prog = cible > 0 ? Math.min(1, actuel / cible) : 0;
    const n = moisEntre(o.echeance);
    // Versement mensuel nécessaire pour atteindre la cible à l'échéance
    let necessaire = null, interets = 0;
    if (reste === 0) necessaire = 0;
    else if (n !== null && n > 0) {
      const g = Math.pow(1 + r, n);
      const manque = cible - actuel * g;
      necessaire = manque <= 0 ? 0 : Math.abs(r) < 1e-9 ? manque / n : manque * r / (g - 1);
      interets = Math.max(0, cible - actuel - necessaire * n);
    }
    // Date d'atteinte au rythme de versement choisi (simulation mois par mois, 100 ans au plus)
    let atteinte = null;
    if (reste === 0) atteinte = 'atteint';
    else if (mensuel > 0 || r > 0) {
      let v = actuel, m = 0;
      while (v < cible && m < 1200) { v = v * (1 + r) + mensuel; m++; }
      if (v >= cible) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + m); atteinte = d; }
    }
    const enAvance = necessaire !== null && (necessaire === 0 || mensuel >= necessaire - 0.5);
    return { cible, actuel, mensuel, reste, prog, n, necessaire, atteinte, enAvance, R, interets };
  }

  function viewObjectifs(root) {
    root.innerHTML = `${subnav('objectifs')}<h1>Mes objectifs</h1>
      <p class="lead">Fixez-vous des objectifs chiffrés avec une date : Horus vous indique combien mettre de côté chaque mois et si vous êtes dans les temps.</p>
      ${emptyBanner()}
      <div class="kpis">${kpi('o1', 'Effort mensuel nécessaire', true)}${kpi('o2', 'Votre capacité d\'épargne')}${kpi('o3', 'Objectifs atteints')}${kpi('o4', 'Progression globale')}</div>
      <div class="panel"><h2>Où en sont vos objectifs</h2><div class="chart-box small" id="ocbox"><canvas id="oc1"></canvas></div><p class="chart-empty" id="oe1" hidden>Ajoutez un objectif pour suivre votre progression.</p></div>
      <div class="obj-models"><span>Idées d'objectifs :</span>
        <button type="button" class="chip" data-modele="matelas">Matelas de sécurité</button>
        <button type="button" class="chip" data-modele="apport">Apport immobilier</button>
        <button type="button" class="chip" data-modele="retraite">Préparer la retraite</button>
        <button type="button" class="chip" data-modele="projet">Voyage ou projet</button></div>
      <div class="panel le-panel"><h2>Vos objectifs</h2><div id="lObj"></div></div>
      <p class="note" id="on1"></p>
      ${outilsDonnees()}`;
    bindEmptyBanner(root); bindOutils(root);

    const s1 = css('--s1'), s2 = css('--s2'), border = css('--border');
    const o1 = baseOptions({ indexAxis: 'y' });
    o1.scales = {
      x: { stacked: true, grid: { color: border }, border: { display: false }, ticks: { color: css('--muted'), callback: (v) => compact(v) } },
      y: { stacked: true, grid: { display: false }, ticks: { color: css('--text'), callback: function (v) {
        const l = String(this.getLabelForValue(v)); const max = innerWidth < 640 ? 16 : 30;
        return l.length > max ? l.slice(0, max - 1) + '…' : l; } } }
    };
    o1.plugins.tooltip = { callbacks: { title: (items) => (data.objectifs[items[0].dataIndex] || {}).nom || '', label: (ctx) => ' ' + ctx.dataset.label + ' : ' + eur(ctx.parsed.x) } };
    const c1 = makeChart('oc1', {
      type: 'bar',
      data: { labels: [], datasets: [
        { label: 'Déjà réuni', data: [], backgroundColor: s2, borderRadius: 3 },
        { label: 'Reste à réunir', data: [], backgroundColor: alpha(s1, .25), borderColor: s1, borderWidth: 1, borderRadius: 3 }
      ] },
      options: o1
    });

    const extra = (o) => `<div class="obj-progress"><div class="bar"><span style="width:0%"></span></div><div class="obj-status"></div></div>`;

    const refreshRow = (o, row, t) => {
      if (!row) return;
      if (!row.dataset.source) row.dataset.source = o.source || 'manuel';
      const a = analyse(o, t);
      row.querySelector('.bar span').style.width = (a.prog * 100).toFixed(1) + '%';
      row.querySelector('.bar').classList.toggle('done', a.reste === 0 && a.cible > 0);
      const actuelCell = row.querySelector('.le-actuel');
      if (actuelCell) {
        // relié au patrimoine : le montant est calculé, la case est en lecture seule
        const inp = actuelCell.querySelector('input');
        const lie = o.source && o.source !== 'manuel';
        inp.disabled = lie;
        if (lie) inp.value = Math.round(a.actuel);
        else if (inp.value === '' || document.activeElement !== inp) inp.value = num(o.actuel) || 0;
      }
      let s = `<strong>${pct(a.prog)}</strong> · ${eur(a.actuel)} sur ${eur(a.cible)}`;
      if (a.cible <= 0) s = 'Indiquez le montant à atteindre.';
      else if (a.reste === 0) s += ' · 🎉 Objectif atteint !';
      else {
        if (a.n !== null && a.n <= 0) s += ` · ⚠ L'échéance est passée, il manque ${eur(a.reste)}.`;
        else if (a.necessaire === 0) s += ' · Grâce au rendement, ce que vous avez déjà réuni suffit pour atteindre l\'objectif à l\'échéance, sans nouveau versement.';
        else if (a.necessaire !== null) s += ` · Il faut mettre de côté <strong>${eur(a.necessaire)}/mois</strong> pendant ${a.n} mois${a.interets >= 1 ? `, les intérêts apportant environ ${eur(a.interets)}` : ''}.`;
        if (a.atteinte instanceof Date) s += ` ${a.mensuel > 0 ? `À ${eur(a.mensuel)}/mois` : 'Sans nouveau versement'}, vous l'atteindrez en ${fmtDate(a.atteinte)}${a.necessaire !== null && a.n > 0 ? (a.enAvance ? ' : vous êtes dans les temps ✓' : ' : c\'est après votre échéance') : ''}.`;
        else if (a.mensuel > 0) s += ` À ${eur(a.mensuel)}/mois, l'objectif n'est pas atteint en moins de 100 ans.`;
        else s += ' Indiquez combien vous versez chaque mois pour estimer la date d\'atteinte.';
        s += a.R !== 0
          ? ` <span class="hint">Avec un rendement de ${pct(a.R)} par an, net de frais : c'est une hypothèse, les marchés ne garantissent rien.</span>`
          : ' <span class="hint">Sans rendement : indiquez-en un si cet argent est placé.</span>';
      }
      row.querySelector('.obj-status').innerHTML = s;
    };

    const refresh = (changed, row) => {
      const t = totaux();
      const as = data.objectifs.map((o) => analyse(o, t));
      if (changed && row) refreshRow(changed, row, t);
      else data.objectifs.forEach((o) => refreshRow(o, document.querySelector(`.le-row[data-id="${o.id}"]`), t));
      const effort = as.reduce((s, a) => s + (a.necessaire || 0), 0);
      const atteints = as.filter((a) => a.reste === 0 && a.cible > 0).length;
      const totC = as.reduce((s, a) => s + a.cible, 0), totA = as.reduce((s, a) => s + Math.min(a.actuel, a.cible), 0);
      setText('o1', eur(effort) + '/mois');
      setText('o2', t.revenus > 0 ? eur(t.epargne) + '/mois' : '—', t.revenus > 0 ? (t.epargne >= effort ? 'pos' : 'neg') : '');
      setText('o3', data.objectifs.length ? atteints + ' sur ' + data.objectifs.length : '—');
      setText('o4', totC > 0 ? pct(totA / totC) : '—');

      if (c1) {
        c1.data.labels = data.objectifs.map((o) => o.nom || 'Objectif sans nom');
        c1.data.datasets[0].data = as.map((a) => Math.min(a.actuel, a.cible));
        c1.data.datasets[1].data = as.map((a) => a.reste);
        c1.update();
      }
      document.getElementById('ocbox').style.height = Math.max(160, 70 + data.objectifs.length * 46) + 'px';
      document.getElementById('oe1').hidden = data.objectifs.length > 0;

      const on1 = document.getElementById('on1');
      if (!data.objectifs.length) on1.innerHTML = 'Un bon objectif est <strong>chiffré</strong> et <strong>daté</strong>. Commencez par votre matelas de sécurité, puis vos projets à moyen terme et votre retraite.';
      else if (t.revenus === 0) on1.innerHTML = 'Renseignez votre <a href="#budget">budget</a> pour vérifier que votre capacité d\'épargne suffit à financer vos objectifs.';
      else if (t.epargne >= effort) on1.innerHTML = `<strong>Bonne nouvelle :</strong> votre capacité d'épargne (${eur(t.epargne)}/mois) couvre l'effort nécessaire pour tous vos objectifs (${eur(effort)}/mois).`;
      else on1.innerHTML = `<strong>À ajuster :</strong> vos objectifs demandent ${eur(effort)}/mois alors que votre capacité d'épargne est de ${eur(t.epargne)}/mois. Vous pouvez repousser une échéance, réduire un montant ou revoir certaines dépenses.`;
      if (data.objectifs.some((o) => o.source && o.source !== 'manuel')) on1.innerHTML += '<br>Les objectifs reliés à votre patrimoine se mettent à jour quand vous modifiez vos montants sur la page Patrimoine.';
    };

    const editor = listEditor({
      el: document.getElementById('lObj'), items: data.objectifs, onChange: (o, row) => {
        if (o && row) {
          const prev = row.dataset.source || o.source;
          if (o.source !== prev && num(o.rendement) === rendementDefaut(prev)) {
            o.rendement = rendementDefaut(o.source); save();
            const inp = row.querySelector('[data-k="rendement"]'); if (inp) inp.value = o.rendement;
          }
          row.dataset.source = o.source;
        }
        refresh(o, row);
      },
      cols: [
        { key: 'nom', label: 'Objectif', type: 'text', placeholder: 'Ex. Apport pour un achat' },
        { key: 'cible', label: 'Montant à atteindre', type: 'number', step: 100 },
        { key: 'source', label: 'Déjà réuni', type: 'select', options: SOURCES_OBJ },
        { key: 'actuel', label: 'Montant déjà réuni', type: 'number', step: 100 },
        { key: 'echeance', label: 'Échéance', type: 'month' },
        { key: 'mensuel', label: 'Je verse chaque mois', type: 'number', unit: '€/mois', step: 10 },
        { key: 'rendement', label: 'Rendement espéré', type: 'number', unit: '%/an', step: 0.5 }
      ],
      nouveau: () => ({ nom: '', cible: 0, source: 'manuel', actuel: 0, echeance: decalerMois(12), mensuel: 0, rendement: 0 }),
      vide: 'Aucun objectif pour l\'instant. Choisissez une idée ci-dessus ou ajoutez le vôtre.', ajouter: 'Ajouter un objectif', extra
    });

    root.querySelector('.obj-models').addEventListener('click', (e) => {
      const m = e.target.dataset && e.target.dataset.modele;
      if (!m) return;
      const t = totaux();
      const dep = t.depenses > 0 ? t.depenses : 2000;
      const modeles = {
        matelas: { nom: 'Matelas de sécurité (6 mois de dépenses)', cible: Math.round(dep * 6 / 100) * 100, source: 'matelas', echeance: decalerMois(12) },
        apport: { nom: 'Apport pour un achat immobilier', cible: 30000, source: 'manuel', echeance: decalerMois(36) },
        retraite: { nom: 'Capital pour la retraite', cible: 300000, source: 'financier', echeance: decalerMois(12 * 25) },
        projet: { nom: 'Voyage ou projet', cible: 5000, source: 'manuel', echeance: decalerMois(12) }
      };
      data.objectifs.push(Object.assign({ id: uid(), actuel: 0, mensuel: 0, rendement: rendementDefaut(modeles[m].source) }, modeles[m]));
      save(); editor.draw(); refresh();
    });
    refresh();
  }

  // ---------------------------------------------------------------------------
  // Sauvegarde, import et effacement des données
  // ---------------------------------------------------------------------------
  function outilsDonnees() {
    return `<details class="table data-tools"><summary>Vos données</summary>
      <p class="le-hint">Vos chiffres sont enregistrés uniquement sur cet appareil, dans ce navigateur. Pour les retrouver sur un autre appareil ou les mettre à l'abri, exportez-les dans un fichier puis importez ce fichier ailleurs.</p>
      <div class="tools-row"><button type="button" class="btn ghost" data-tool="export">Exporter mes données</button>
      <label class="btn ghost">Importer un fichier<input type="file" accept="application/json,.json" data-tool="import" hidden></label>
      <button type="button" class="btn danger" data-tool="clear">Tout effacer</button></div><p class="le-hint" id="toolMsg" role="status"></p></details>`;
  }
  function bindOutils(root) {
    const msg = (t) => { const el = root.querySelector('#toolMsg'); if (el) el.textContent = t; };
    root.querySelectorAll('[data-tool]').forEach((el) => {
      const tool = el.dataset.tool;
      if (tool === 'import') {
        el.addEventListener('change', () => {
          const f = el.files && el.files[0];
          if (!f) return;
          f.text().then((txt) => {
            const d = JSON.parse(txt);
            if (!d || !Array.isArray(d.actifs)) throw new Error('format');
            store.set(KEY, d); data = load(); H.render();
          }).catch(() => msg('Ce fichier n\'a pas pu être lu. Choisissez un fichier exporté depuis Horus.'));
        });
        return;
      }
      let armed = false;
      el.addEventListener('click', () => {
        if (tool === 'export') {
          const blob = new Blob([JSON.stringify(Object.assign({ app: 'Horus', exporte: new Date().toISOString() }, data), null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = 'horus-mes-donnees-' + new Date().toISOString().slice(0, 10) + '.json';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          msg('Fichier téléchargé.');
        } else if (tool === 'clear') {
          // double clic de confirmation plutôt qu'une boîte de dialogue
          if (!armed) { armed = true; el.textContent = 'Confirmer l\'effacement'; msg('Cliquez à nouveau pour effacer patrimoine, budget et objectifs de cet appareil.'); setTimeout(() => { armed = false; el.textContent = 'Tout effacer'; }, 5000); return; }
          data = vide(); store.set(KEY, data); H.render();
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Accueil : résumé de la situation + page qui regroupe les simulateurs
  // ---------------------------------------------------------------------------
  const homeOrig = H.ROUTES[''];
  function viewHome(root) {
    homeOrig(root);
    const t = totaux();
    const hasData = data.actifs.length || data.revenus.length || data.objectifs.length;
    const card = (href, ico, titre, p) => `<a class="card-link" href="${href}"><span class="tag">${ico}</span><h3>${titre}</h3><p>${p}</p></a>`;
    const resume = hasData
      ? `<div class="kpis home-kpis">
          <a class="kpi main" href="#patrimoine"><div class="lbl">Patrimoine net</div><div class="val">${eur(t.net)}</div></a>
          <a class="kpi" href="#budget"><div class="lbl">Épargne possible</div><div class="val ${t.epargne >= 0 ? 'pos' : 'neg'}">${t.revenus ? eur(t.epargne) + '/mois' : '—'}</div></a>
          <a class="kpi" href="#patrimoine"><div class="lbl">Matelas de sécurité</div><div class="val">${eur(t.parFamille.matelas)}</div></a>
          <a class="kpi" href="#objectifs"><div class="lbl">Objectifs</div><div class="val">${data.objectifs.length}</div></a></div>`
      : '';
    const bloc = document.createElement('section');
    bloc.innerHTML = `<h2 class="section-title">Ma situation</h2>${resume}
      <div class="cards three">
        ${card('#patrimoine', '🏛️', 'Patrimoine', 'Tout ce que vous possédez et devez, votre patrimoine net et votre matelas de sécurité.')}
        ${card('#budget', '💶', 'Budget', 'Vos revenus, vos dépenses et votre capacité d\'épargne chaque mois.')}
        ${card('#objectifs', '🎯', 'Objectifs', 'Vos projets chiffrés et datés, avec le suivi de votre progression.')}
      </div><h2 class="section-title">Simulateurs</h2>`;
    const hero = root.querySelector('.hero');
    if (hero) hero.after(bloc); else root.prepend(bloc);
    const lead = root.querySelector('.hero .lead');
    if (lead) lead.textContent = 'Suivez votre patrimoine, votre budget et vos objectifs, puis testez vos projets avec les simulateurs. Changez les chiffres, les graphiques se mettent à jour tout de suite.';
  }
  function viewSimulateurs(root) {
    homeOrig(root);
    const h = root.querySelector('.hero');
    if (h) h.innerHTML = '<h1>Simulateurs</h1><p class="lead">Testez un placement, un crédit ou un investissement locatif avant de vous lancer.</p>';
  }

  Object.assign(H.ROUTES, { '': viewHome, patrimoine: viewPatrimoine, budget: viewBudget, objectifs: viewObjectifs, simulateurs: viewSimulateurs });
  H.render();
})();
