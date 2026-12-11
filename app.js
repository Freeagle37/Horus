/* Horus — simulateurs patrimoniaux (V1)
 * Tout est calculé localement dans le navigateur, aucune donnée n'est envoyée.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Hypothèses fiscales (France, 2026). Modifiables ici en un seul endroit.
  // ---------------------------------------------------------------------------
  // Valeurs à jour dans fiscalite.js (tenu par la veille fiscale) ; valeurs ci-dessous en secours.
  const FISCAL = Object.assign({
    PS: 0.186,        // prélèvements sociaux sur revenus du capital (PEA, CTO) — hausse CSG LFSS 2026
    PS_AV: 0.172,     // prélèvements sociaux assurance vie (non concernée par la hausse)
    IR_PFU: 0.128,    // part impôt sur le revenu du prélèvement forfaitaire unique
    IR_AV8: 0.075,    // assurance vie > 8 ans (versements ≤ 150 000 €)
    ABAT_AV_SEUL: 4600,
    ABAT_AV_COUPLE: 9200,
    HCSF_MAX: 0.35    // taux d'endettement maximal recommandé
  }, window.HORUS_FISCAL || {});

  // ---------------------------------------------------------------------------
  // Utilitaires
  // ---------------------------------------------------------------------------
  const nf0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const nf2 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pf = new Intl.NumberFormat('fr-FR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const eur = (v) => nf0.format(Math.round(v));
  const eur2 = (v) => nf2.format(v);
  const pct = (v) => (isFinite(v) ? pf.format(v) : '—');
  const compact = (v) => {
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' M€';
    if (a >= 1e3) return (v / 1e3).toLocaleString('fr-FR', { maximumFractionDigits: 0 }) + ' k€';
    return Math.round(v) + ' €';
  };
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('horus:' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('horus:' + k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } }
  };

  // Mensualité d'un prêt amortissable à taux fixe
  function mensualite(capital, tauxAnnuel, mois) {
    if (capital <= 0 || mois <= 0) return 0;
    const i = tauxAnnuel / 12;
    if (i === 0) return capital / mois;
    return capital * i / (1 - Math.pow(1 + i, -mois));
  }

  // Tableau d'amortissement agrégé par année
  function amortissement(capital, tauxAnnuel, annees, tauxAssurance) {
    const n = Math.round(annees * 12);
    const m = mensualite(capital, tauxAnnuel, n);
    const assMois = capital * tauxAssurance / 12;
    const i = tauxAnnuel / 12;
    let crd = capital;
    const rows = [];
    for (let y = 1; y <= Math.ceil(n / 12); y++) {
      let int = 0, princ = 0, ass = 0;
      for (let k = 0; k < 12 && (y - 1) * 12 + k < n; k++) {
        const ii = crd * i;
        const p = m - ii;
        int += ii; princ += p; ass += assMois; crd -= p;
      }
      rows.push({ annee: y, interets: int, capital: princ, assurance: ass, crd: Math.max(0, crd) });
    }
    return { mensualite: m, assuranceMois: assMois, rows };
  }

  // ---------------------------------------------------------------------------
  // Graphiques
  // ---------------------------------------------------------------------------
  let charts = [];
  function destroyCharts() { charts.forEach((c) => c.destroy()); charts = []; }

  function baseOptions(extra) {
    const grid = css('--border');
    const muted = css('--muted');
    return Object.assign({
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { color: muted, usePointStyle: true, boxWidth: 8, padding: 14 } },
        tooltip: {
          callbacks: { label: (ctx) => ' ' + ctx.dataset.label + ' : ' + eur(ctx.parsed.y ?? ctx.parsed) }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 12 } },
        y: { grid: { color: grid }, border: { display: false }, ticks: { color: muted, callback: (v) => compact(v) } }
      }
    }, extra || {});
  }

  function makeChart(canvasId, config) {
    const el = document.getElementById(canvasId);
    if (!el || typeof Chart === 'undefined') return null;
    const c = new Chart(el, config);
    charts.push(c);
    return c;
  }

  function updateChart(chart, labels, datasetsData) {
    if (!chart) return;
    chart.data.labels = labels;
    datasetsData.forEach((d, i) => { chart.data.datasets[i].data = d; });
    chart.update();
  }

  const alpha = (hex, a) => {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  };

  // ---------------------------------------------------------------------------
  // Formulaires
  // ---------------------------------------------------------------------------
  function fieldHtml(f) {
    if (f.type === 'select') {
      return `<div class="field"><label for="${f.id}">${esc(f.label)}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</label>
        <div class="inp"><select id="${f.id}" name="${f.id}">${f.options.map((o) => `<option value="${o.value}">${esc(o.label)}</option>`).join('')}</select></div></div>`;
    }
    return `<div class="field"><label for="${f.id}">${esc(f.label)}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</label>
      <div class="inp"><input id="${f.id}" name="${f.id}" type="number" inputmode="decimal" min="${f.min}" max="${f.max}" step="${f.step}"><span class="unit">${esc(f.unit || '')}</span></div>
      ${f.range !== false ? `<input type="range" data-for="${f.id}" min="${f.min}" max="${f.max}" step="${f.step}" aria-label="${esc(f.label)}">` : ''}</div>`;
  }

  function formHtml(groups) {
    return groups.map((g) => `<fieldset><legend>${esc(g.legend)}</legend>${g.fields.map(fieldHtml).join('')}</fieldset>`).join('');
  }

  // Branche les champs, restaure les valeurs sauvegardées, appelle onChange(values)
  function bindForm(root, key, groups, onChange) {
    const fields = groups.flatMap((g) => g.fields);
    const saved = store.get(key) || {};
    const values = {};
    fields.forEach((f) => {
      const el = root.querySelector('#' + f.id);
      const v = saved[f.id] !== undefined ? saved[f.id] : f.value;
      el.value = v;
      values[f.id] = f.type === 'select' ? String(v) : Number(v);
      const range = root.querySelector(`input[type=range][data-for="${f.id}"]`);
      if (range) range.value = v;
      const apply = (raw, from) => {
        if (f.type === 'select') values[f.id] = raw;
        else {
          let n = parseFloat(String(raw).replace(',', '.'));
          if (!isFinite(n)) return;
          values[f.id] = n;
          if (from !== 'input') el.value = raw;
          if (range && from !== 'range') range.value = n;
        }
        store.set(key, values);
        onChange(values);
      };
      el.addEventListener('input', () => apply(el.value, 'input'));
      el.addEventListener('change', () => apply(el.value, 'input'));
      if (range) range.addEventListener('input', () => apply(range.value, 'range'));
    });
    return values;
  }

  function kpi(id, label, main) {
    return `<div class="kpi${main ? ' main' : ''}"><div class="lbl">${esc(label)}</div><div class="val" id="${id}">—</div></div>`;
  }
  const setText = (id, txt, cls) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = txt;
    el.classList.remove('pos', 'neg');
    if (cls) el.classList.add(cls);
  };

  function simLayout(title, lead, groups, rightHtml) {
    return `<h1>${esc(title)}</h1><p class="lead">${lead}</p>
      <div class="sim"><form class="panel form" onsubmit="return false">${formHtml(groups)}
        <button type="button" class="reset seg" style="width:100%;justify-content:center;border:0;color:var(--muted);cursor:pointer;padding:8px;font:inherit;font-size:.85rem">Réinitialiser les valeurs</button></form>
      <section>${rightHtml}</section></div>`;
  }

  function bindReset(root, key) {
    const b = root.querySelector('.reset');
    if (b) b.addEventListener('click', () => { store.set(key, null); render(); });
  }

  // ---------------------------------------------------------------------------
  // 1. Épargne et intérêts composés (regroupe l'ancien « Intérêts composés »
  //    et « Investissement programmé »)
  // ---------------------------------------------------------------------------
  const SIM_EPARGNE = {
    key: 'epargne',
    groups: [
      { legend: 'Vos versements', fields: [
        { id: 'initial', label: 'Capital de départ', unit: '€', min: 0, max: 500000, step: 500, value: 1000 },
        { id: 'mensuel', label: 'Versement mensuel', unit: '€/mois', min: 0, max: 5000, step: 10, value: 200, hint: '0 = capital placé seul' },
        { id: 'duree', label: 'Durée', unit: 'ans', min: 1, max: 50, step: 1, value: 20 }
      ] },
      { legend: 'Votre placement', fields: [
        { id: 'taux', label: 'Rendement annuel moyen', unit: '%', min: 0, max: 15, step: 0.1, value: 6, hint: 'avant frais' },
        { id: 'frais', label: 'Frais annuels', unit: '%', min: 0, max: 4, step: 0.05, value: 0.5, hint: 'ETF ≈ 0,2 %, fonds ≈ 2 %' },
        { id: 'enveloppe', label: 'Enveloppe', type: 'select', value: 'PEA', options: [
          { value: 'PEA', label: 'PEA' }, { value: 'AV', label: 'Assurance vie' }, { value: 'CTO', label: 'Compte-titres (CTO)' },
          { value: 'AUCUNE', label: 'Sans enveloppe (avant impôts)' }] },
        { id: 'foyer', label: 'Foyer (assurance vie)', type: 'select', value: 'seul', options: [
          { value: 'seul', label: 'Personne seule' }, { value: 'couple', label: 'Couple (imposition commune)' }] }
      ] },
      { legend: 'Pouvoir d\'achat', fields: [
        { id: 'inflation', label: 'Inflation annuelle', unit: '%', min: 0, max: 8, step: 0.1, value: 2, hint: 'hypothèse' }
      ] }
    ]
  };

  // Reprend les valeurs déjà saisies dans l'ancien simulateur « Investissement programmé »
  (function migrerAnciennesValeurs() {
    try {
      if (store.get(SIM_EPARGNE.key)) return;
      const old = store.get('programme');
      if (old) store.set(SIM_EPARGNE.key, old);
    } catch (e) { /* rien à reprendre */ }
  })();

  function impotSortie(env, foyer, duree, verse, gain) {
    if (env === 'AUCUNE') return { impot: 0, detail: 'Calcul avant impôts : choisissez une enveloppe pour estimer la fiscalité à la sortie.' };
    if (gain <= 0) return { impot: 0, detail: 'Pas de plus-value, donc pas d\'impôt.' };
    if (env === 'PEA') {
      if (duree >= 5) return { impot: gain * FISCAL.PS, detail: `PEA de plus de 5 ans : plus-value exonérée d'impôt sur le revenu, seuls les prélèvements sociaux (${pct(FISCAL.PS)}) s'appliquent.` };
      return { impot: gain * (FISCAL.PS + FISCAL.IR_PFU), detail: `PEA de moins de 5 ans : retrait au prélèvement forfaitaire (${pct(FISCAL.PS + FISCAL.IR_PFU)}) et clôture du plan.` };
    }
    if (env === 'AV') {
      const ps = gain * FISCAL.PS_AV;
      if (duree >= 8) {
        const abat = foyer === 'couple' ? FISCAL.ABAT_AV_COUPLE : FISCAL.ABAT_AV_SEUL;
        const ir = Math.max(0, gain - abat) * FISCAL.IR_AV8;
        return { impot: ps + ir, detail: `Assurance vie de plus de 8 ans : abattement de ${eur(abat)} sur les gains puis ${pct(FISCAL.IR_AV8)} d'impôt, plus ${pct(FISCAL.PS_AV)} de prélèvements sociaux. Hypothèse : retrait total en une fois et versements inférieurs à 150 000 €.${verse > 150000 ? ' Attention : vos versements dépassent 150 000 €, une partie serait taxée à 12,8 %, l\'impôt est donc sous-estimé.' : ''}` };
      }
      return { impot: ps + gain * FISCAL.IR_PFU, detail: `Assurance vie de moins de 8 ans : prélèvement forfaitaire de ${pct(FISCAL.PS_AV + FISCAL.IR_PFU)} sur les gains.` };
    }
    return { impot: gain * (FISCAL.PS + FISCAL.IR_PFU), detail: `Compte-titres : prélèvement forfaitaire unique (« flat tax ») de ${pct(FISCAL.PS + FISCAL.IR_PFU)} sur la plus-value.` };
  }

  function viewEpargne(root) {
    root.innerHTML = simLayout('Épargne et intérêts composés',
      'Placez un capital, ajoutez (ou non) un versement chaque mois, et voyez comment les intérêts produisent eux-mêmes des intérêts, frais, impôts et inflation compris.',
      SIM_EPARGNE.groups,
      `<div class="kpis">${kpi('k1', 'Net après impôts', true)}${kpi('k2', 'Total versé')}${kpi('k3', 'Intérêts gagnés')}${kpi('k4', 'En euros d\'aujourd\'hui')}</div>
       <div class="charts two">
         <div class="panel"><h2>Versements et valeur de votre épargne</h2><div class="chart-box"><canvas id="c1"></canvas></div></div>
         <div class="panel"><h2>Ce que devient votre capital final</h2><div class="chart-box small"><canvas id="c2"></canvas></div></div>
       </div>
       <p class="note" id="n1"></p>`);

    const s1 = css('--s1'), s2 = css('--s2'), s3 = css('--s3'), muted = css('--muted');
    const c1 = makeChart('c1', {
      type: 'line',
      data: { labels: [], datasets: [
        { label: 'Valeur de l\'épargne', data: [], borderColor: s2, backgroundColor: alpha(s2, .18), fill: true, pointRadius: 0, borderWidth: 2, tension: .2 },
        { label: 'Total versé', data: [], borderColor: s1, backgroundColor: alpha(s1, .18), fill: true, pointRadius: 0, borderWidth: 2, tension: 0 },
        { label: 'Valeur sans frais', data: [], borderColor: muted, borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5, fill: false },
        { label: 'En euros d\'aujourd\'hui', data: [], borderColor: s3, borderDash: [2, 3], pointRadius: 0, borderWidth: 1.5, fill: false }
      ] },
      options: baseOptions()
    });
    const c2 = makeChart('c2', {
      type: 'doughnut',
      data: { labels: ['Vos versements', 'Gain net', 'Impôts', 'Perdu en frais'], datasets: [{ data: [], backgroundColor: [s1, s2, s3, muted], borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '62%',
        plugins: { legend: { position: 'bottom', labels: { color: muted, usePointStyle: true, boxWidth: 8, padding: 12 } },
          tooltip: { callbacks: { label: (ctx) => ' ' + ctx.label + ' : ' + eur(ctx.parsed) } } } }
    });

    const update = (v) => {
      const r = v.taux / 100, f = v.frais / 100, inf = (v.inflation || 0) / 100;
      const mNet = Math.pow((1 + r) * (1 - f), 1 / 12) - 1;
      const mBrut = Math.pow(1 + r, 1 / 12) - 1;
      let val = v.initial, valSF = v.initial, verse = v.initial;
      const labels = ['Départ'], dVal = [val], dVer = [verse], dSF = [valSF], dReel = [val];
      for (let m = 1; m <= v.duree * 12; m++) {
        val = val * (1 + mNet) + v.mensuel;
        valSF = valSF * (1 + mBrut) + v.mensuel;
        verse += v.mensuel;
        if (m % 12 === 0) {
          labels.push('An ' + m / 12); dVal.push(val); dVer.push(verse); dSF.push(valSF);
          dReel.push(val / Math.pow(1 + inf, m / 12));
        }
      }
      updateChart(c1, labels, [dVal, dVer, dSF, dReel]);
      const gain = val - verse;
      const tax = impotSortie(v.enveloppe, v.foyer, v.duree, verse, gain);
      const net = val - tax.impot;
      const coutFrais = valSF - val;
      const netReel = net / Math.pow(1 + inf, v.duree);
      updateChart(c2, c2.data.labels, [[Math.min(verse, val), Math.max(0, gain - tax.impot), tax.impot, coutFrais]]);
      setText('k1', eur(net));
      setText('k2', eur(verse));
      setText('k3', eur(gain), gain >= 0 ? 'pos' : 'neg');
      setText('k4', eur(netReel));
      const rNet = (1 + r) * (1 - f) - 1;
      const doubling = rNet > 0 ? Math.log(2) / Math.log(1 + rNet) : Infinity;
      const multi = verse > 0 ? net / verse : 0;
      document.getElementById('n1').innerHTML = `<strong>Intérêts composés :</strong> ${isFinite(doubling)
          ? `à ${pct(rNet)} par an après frais, une somme placée double environ tous les <strong>${doubling.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ans</strong>. `
          : 'avec un rendement nul après frais, votre épargne ne grossit pas. '}Chaque euro versé devient ${multi > 0 ? '<strong>' + multi.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' €</strong>' : '—'} net d'impôts au bout de ${v.duree} ans.<br>
        <strong>Fiscalité :</strong> ${esc(tax.detail)} Impôt estimé : <strong>${eur(tax.impot)}</strong>.<br>
        <strong>Frais :</strong> ${v.frais.toLocaleString('fr-FR')} % par an vous coûtent ${eur(coutFrais)} sur ${v.duree} ans, soit ${pct(valSF > 0 ? coutFrais / valSF : 0)} du capital que vous auriez eu sans frais.<br>
        <strong>Inflation :</strong> avec ${pct(inf)} par an, votre capital net aura le pouvoir d'achat de ${eur(netReel)} d'aujourd'hui (courbe pointillée).<br>
        Hypothèses : rendement constant chaque année (en réalité les marchés fluctuent), intérêts capitalisés chaque mois, versements en fin de mois, frais prélevés sur l'encours.`;
    };
    update(bindForm(root, SIM_EPARGNE.key, SIM_EPARGNE.groups, update));
    bindReset(root, SIM_EPARGNE.key);
  }

  // ---------------------------------------------------------------------------
  // 2. Crédit immobilier
  // ---------------------------------------------------------------------------
  const SIM_CREDIT = {
    key: 'credit',
    groups: [
      { legend: 'Votre projet', fields: [
        { id: 'prix', label: 'Prix du bien', unit: '€', min: 20000, max: 1500000, step: 5000, value: 250000 },
        { id: 'type', label: 'Type de bien', type: 'select', value: 'ancien', options: [
          { value: 'ancien', label: 'Ancien (frais de notaire ≈ 7,5 %)' }, { value: 'neuf', label: 'Neuf (frais de notaire ≈ 2,5 %)' }] },
        { id: 'apport', label: 'Apport personnel', unit: '€', min: 0, max: 500000, step: 1000, value: 30000 }
      ] },
      { legend: 'Votre prêt', fields: [
        { id: 'taux', label: 'Taux nominal', unit: '%', min: 0, max: 8, step: 0.05, value: 3.3, hint: 'hors assurance' },
        { id: 'duree', label: 'Durée', unit: 'ans', min: 5, max: 25, step: 1, value: 25 },
        { id: 'assurance', label: 'Assurance emprunteur', unit: '%/an', min: 0, max: 1, step: 0.01, value: 0.3, hint: 'du capital emprunté' }
      ] },
      { legend: 'Vos revenus', fields: [
        { id: 'revenus', label: 'Revenus nets du foyer', unit: '€/mois', min: 0, max: 30000, step: 100, value: 4500 }
      ] }
    ]
  };

  function viewCredit(root) {
    root.innerHTML = simLayout('Crédit immobilier',
      'Calculez votre mensualité, le coût total de votre prêt et vérifiez votre taux d\'endettement.',
      SIM_CREDIT.groups,
      `<div class="kpis">${kpi('k1', 'Mensualité (assurance incluse)', true)}${kpi('k2', 'Montant emprunté')}${kpi('k3', 'Coût total du crédit')}${kpi('k4', 'Taux d\'endettement')}</div>
       <div class="panel"><h2>Ce que vous remboursez chaque année</h2><div class="chart-box"><canvas id="c1"></canvas></div>
       <p class="note" id="n1"></p>
       <details class="table"><summary>Tableau d'amortissement (par année)</summary><div class="tbl-wrap"><table id="t1"></table></div></details></div>`);

    const s1 = css('--s1'), s3 = css('--s3'), s4 = css('--s4'), muted = css('--muted');
    const opts = baseOptions();
    opts.scales.x.stacked = true; opts.scales.y.stacked = true;
    opts.scales.y2 = { position: 'right', grid: { display: false }, border: { display: false }, ticks: { color: muted, callback: (v) => compact(v) } };
    const chart = makeChart('c1', {
      type: 'bar',
      data: { labels: [], datasets: [
        { label: 'Capital remboursé', data: [], backgroundColor: s1, stack: 'a', borderRadius: 2 },
        { label: 'Intérêts', data: [], backgroundColor: s3, stack: 'a', borderRadius: 2 },
        { label: 'Assurance', data: [], backgroundColor: s4, stack: 'a', borderRadius: 2 },
        { label: 'Capital restant dû (échelle de droite)', data: [], type: 'line', yAxisID: 'y2', borderColor: muted, pointRadius: 0, borderWidth: 2 }
      ] },
      options: opts
    });

    const update = (v) => {
      const notaire = v.prix * (v.type === 'neuf' ? 0.025 : 0.075);
      const emprunt = Math.max(0, v.prix + notaire - v.apport);
      const a = amortissement(emprunt, v.taux / 100, v.duree, v.assurance / 100);
      const mens = a.mensualite + a.assuranceMois;
      const totInt = a.rows.reduce((s, r) => s + r.interets, 0);
      const totAss = a.rows.reduce((s, r) => s + r.assurance, 0);
      const endet = v.revenus > 0 ? mens / v.revenus : Infinity;
      updateChart(chart, a.rows.map((r) => 'An ' + r.annee), [a.rows.map((r) => r.capital), a.rows.map((r) => r.interets), a.rows.map((r) => r.assurance), a.rows.map((r) => r.crd)]);
      setText('k1', eur2(mens));
      setText('k2', eur(emprunt));
      setText('k3', eur(totInt + totAss), 'neg');
      setText('k4', pct(endet), endet <= FISCAL.HCSF_MAX ? 'pos' : 'neg');
      const okEndet = endet <= FISCAL.HCSF_MAX;
      document.getElementById('n1').innerHTML = `Frais de notaire estimés : <strong>${eur(notaire)}</strong>. Votre apport couvre d'abord ces frais, le reste est emprunté.
        Sur ${v.duree} ans, vous payez <strong>${eur(totInt)}</strong> d'intérêts et <strong>${eur(totAss)}</strong> d'assurance.<br>
        ${okEndet ? `✓ Votre taux d'endettement reste sous la limite de ${pct(FISCAL.HCSF_MAX)} recommandée par le HCSF.` : `⚠ Votre taux d'endettement dépasse ${pct(FISCAL.HCSF_MAX)}, la limite au-delà de laquelle les banques refusent le plus souvent. Il faudrait réduire le montant, allonger la durée ou augmenter l'apport.`}
        Les banques regardent aussi le reste à vivre. Calcul indicatif hors frais de garantie et de dossier.`;
      const t = document.getElementById('t1');
      t.innerHTML = '<thead><tr><th>Année</th><th>Capital</th><th>Intérêts</th><th>Assurance</th><th>Restant dû</th></tr></thead><tbody>' +
        a.rows.map((r) => `<tr><td>${r.annee}</td><td>${eur(r.capital)}</td><td>${eur(r.interets)}</td><td>${eur(r.assurance)}</td><td>${eur(r.crd)}</td></tr>`).join('') + '</tbody>';
    };
    update(bindForm(root, SIM_CREDIT.key, SIM_CREDIT.groups, update));
    bindReset(root, SIM_CREDIT.key);
  }

  // ---------------------------------------------------------------------------
  // 3. Rendement locatif
  // ---------------------------------------------------------------------------
  const SIM_LOC = {
    key: 'locatif',
    groups: [
      { legend: 'L\'achat', fields: [
        { id: 'prix', label: 'Prix d\'achat', unit: '€', min: 10000, max: 1500000, step: 5000, value: 180000 },
        { id: 'notaire', label: 'Frais de notaire', unit: '%', min: 0, max: 10, step: 0.1, value: 7.5, hint: 'ancien ≈ 7,5 %' },
        { id: 'travaux', label: 'Travaux et ameublement', unit: '€', min: 0, max: 300000, step: 1000, value: 10000 }
      ] },
      { legend: 'La location', fields: [
        { id: 'loyer', label: 'Loyer mensuel hors charges', unit: '€', min: 0, max: 10000, step: 10, value: 850 },
        { id: 'vacance', label: 'Vacance locative', unit: 'mois/an', min: 0, max: 6, step: 0.5, value: 0.5 },
        { id: 'taxe', label: 'Taxe foncière', unit: '€/an', min: 0, max: 10000, step: 50, value: 900 },
        { id: 'charges', label: 'Charges non récupérables', unit: '€/an', min: 0, max: 20000, step: 50, value: 700, hint: 'copro, PNO, entretien' },
        { id: 'gestion', label: 'Frais de gestion', unit: '% loyers', min: 0, max: 12, step: 0.5, value: 0, hint: 'agence ≈ 7 %' }
      ] },
      { legend: 'Le financement', fields: [
        { id: 'apport', label: 'Apport', unit: '€', min: 0, max: 1500000, step: 1000, value: 25000 },
        { id: 'taux', label: 'Taux du prêt', unit: '%', min: 0, max: 8, step: 0.05, value: 3.4 },
        { id: 'duree', label: 'Durée du prêt', unit: 'ans', min: 5, max: 25, step: 1, value: 20 },
        { id: 'assurance', label: 'Assurance emprunteur', unit: '%/an', min: 0, max: 1, step: 0.01, value: 0.3 }
      ] }
    ]
  };

  function viewLocatif(root) {
    root.innerHTML = simLayout('Rendement locatif',
      'Estimez la rentabilité d\'un investissement locatif et ce qu\'il vous coûte ou rapporte chaque mois.',
      SIM_LOC.groups,
      `<div class="kpis">${kpi('k1', 'Cash-flow mensuel', true)}${kpi('k2', 'Rendement brut')}${kpi('k3', 'Rendement net de charges')}${kpi('k4', 'Coût total de l\'opération')}</div>
       <div class="charts two">
         <div class="panel"><h2>Où vont vos loyers (1re année)</h2><div class="chart-box small"><canvas id="c2"></canvas></div></div>
         <div class="panel"><h2>Patrimoine constitué au fil du prêt</h2><div class="chart-box small"><canvas id="c1"></canvas></div></div>
       </div>
       <p class="note" id="n1"></p>`);

    const s1 = css('--s1'), s2 = css('--s2'), s3 = css('--s3'), s4 = css('--s4'), muted = css('--muted');
    const o1 = baseOptions();
    o1.scales.x.stacked = true; o1.scales.y.stacked = true;
    const c1 = makeChart('c1', {
      type: 'bar',
      data: { labels: [], datasets: [
        { label: 'Capital remboursé cumulé', data: [], backgroundColor: s1, stack: 'a', borderRadius: 2 },
        { label: 'Cash-flow cumulé', data: [], backgroundColor: s2, stack: 'a', borderRadius: 2 }
      ] },
      options: o1
    });
    const c2 = makeChart('c2', {
      type: 'doughnut',
      data: { labels: ['Charges et taxe foncière', 'Intérêts', 'Assurance', 'Capital remboursé', 'Reste pour vous'], datasets: [{ data: [], backgroundColor: [muted, s3, s4, s1, s2], borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '62%',
        plugins: { legend: { position: 'bottom', labels: { color: muted, usePointStyle: true, boxWidth: 8, padding: 10 } },
          tooltip: { callbacks: { label: (ctx) => ' ' + ctx.label + ' : ' + eur(ctx.parsed) } } } }
    });

    const update = (v) => {
      const cout = v.prix * (1 + v.notaire / 100) + v.travaux;
      const loyersTheo = v.loyer * 12;
      const loyers = v.loyer * Math.max(0, 12 - v.vacance);
      const charges = v.taxe + v.charges + loyers * v.gestion / 100;
      const emprunt = Math.max(0, cout - v.apport);
      const a = amortissement(emprunt, v.taux / 100, v.duree, v.assurance / 100);
      const annuite = (a.mensualite + a.assuranceMois) * 12;
      const cfAn = loyers - charges - annuite;
      const brut = cout > 0 ? loyersTheo / cout : 0;
      const net = cout > 0 ? (loyers - charges) / cout : 0;

      setText('k1', (cfAn >= 0 ? '+' : '') + eur(cfAn / 12), cfAn >= 0 ? 'pos' : 'neg');
      setText('k2', pct(brut));
      setText('k3', pct(net));
      setText('k4', eur(cout));
      // la tuile principale a un fond foncé : on garde la couleur blanche lisible
      document.getElementById('k1').classList.remove('pos', 'neg');

      let capCum = 0, cfCum = 0;
      const labels = [], dCap = [], dCf = [];
      a.rows.forEach((r) => {
        capCum += r.capital;
        cfCum += loyers - charges - (r.capital + r.interets + r.assurance);
        labels.push('An ' + r.annee); dCap.push(capCum); dCf.push(cfCum);
      });
      updateChart(c1, labels, [dCap, dCf]);
      c1.data.datasets[1].backgroundColor = cfCum >= 0 ? s2 : s3;
      c1.data.datasets[1].label = cfCum >= 0 ? 'Cash-flow cumulé' : 'Effort d\'épargne cumulé';
      c1.update();

      const y1 = a.rows[0] || { interets: 0, assurance: 0, capital: 0 };
      updateChart(c2, c2.data.labels, [[charges, y1.interets, y1.assurance, y1.capital, Math.max(0, cfAn)]]);

      const effort = cfAn < 0;
      document.getElementById('n1').innerHTML = `${effort
        ? `<strong>Effort d'épargne :</strong> les loyers ne couvrent pas toutes les dépenses, vous ajoutez environ <strong>${eur(-cfAn / 12)} par mois</strong>. Une partie de cet effort sert quand même à rembourser du capital, donc à vous enrichir.`
        : `<strong>Autofinancement :</strong> les loyers couvrent toutes les dépenses et il vous reste environ <strong>${eur(cfAn / 12)} par mois</strong>.`}
        Montant emprunté : ${eur(emprunt)}, mensualité ${eur2(a.mensualite + a.assuranceMois)} assurance incluse. Repère : un rendement brut de ${pct(brut)} ${brut >= 0.07 ? 'est plutôt élevé' : brut >= 0.05 ? 'est dans la moyenne' : 'est plutôt faible'} pour de la location nue en France.<br>
        Hypothèses : loyers et charges constants, calcul <strong>avant impôts</strong> (micro-foncier, régime réel ou LMNP viendront dans une prochaine version), revalorisation du bien non prise en compte.`;
    };
    update(bindForm(root, SIM_LOC.key, SIM_LOC.groups, update));
    bindReset(root, SIM_LOC.key);
  }

  // ---------------------------------------------------------------------------
  // Accueil
  // ---------------------------------------------------------------------------
  function viewHome(root) {
    const card = (href, ico, t, p) => `<a class="card-link" href="${href}"><span class="tag">${ico}</span><h3>${t}</h3><p>${p}</p></a>`;
    root.innerHTML = `<div class="hero"><h1>Bienvenue sur Horus</h1>
      <p class="lead">Des simulateurs simples pour comprendre et faire grandir votre patrimoine. Changez les chiffres, les graphiques se mettent à jour tout de suite.</p></div>
      <div class="cards">
        ${card('#epargne', '📈', 'Épargne et intérêts composés', 'Un capital placé ou des versements chaque mois : combien vaudra votre épargne dans 10, 20 ou 30 ans, frais et impôts compris ?')}
        ${card('#credit', '🏠', 'Crédit immobilier', 'Mensualité, coût total du prêt et taux d\'endettement.')}
        ${card('#locatif', '🔑', 'Rendement locatif', 'Rendement brut et net, cash-flow et effort d\'épargne d\'un bien à louer.')}
      </div>
      <p class="footer-note">Vos chiffres restent sur votre appareil. Les résultats sont indicatifs et ne constituent pas un conseil en investissement.</p>`;
  }

  // ---------------------------------------------------------------------------
  // Routeur
  // ---------------------------------------------------------------------------
  // « interets » et « programme » : anciennes adresses, gardées pour les favoris.
  const ROUTES = { '': viewHome, epargne: viewEpargne, interets: viewEpargne, programme: viewEpargne, credit: viewCredit, locatif: viewLocatif };

  function render() {
    const route = (location.hash.replace(/^#\/?/, '') || '').split('?')[0];
    const view = ROUTES[route] || viewHome;
    destroyCharts();
    const root = document.getElementById('app');
    view(root);
    document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', (a.dataset.routes || a.dataset.route).split(' ').includes(route)));
    root.focus({ preventScroll: true });
  }

  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
  // Les couleurs des graphiques suivent le thème clair/sombre du système
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render); } catch (e) { /* ancien navigateur */ }

  // ---------------------------------------------------------------------------
  // Installation (PWA)
  // ---------------------------------------------------------------------------
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const b = document.getElementById('installBtn');
    if (b) b.hidden = false;
  });
  document.addEventListener('click', async (e) => {
    if (e.target && e.target.id === 'installBtn' && deferredPrompt) {
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch (err) { /* ignoré */ }
      deferredPrompt = null;
      e.target.hidden = true;
    }
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* hors PWA */ }); });
  }

  // Point d'extension : les autres modules (patrimoine.js…) ajoutent leurs pages ici.
  window.Horus = { ROUTES, render, store, eur, eur2, pct, compact, css, esc, alpha, baseOptions, makeChart, updateChart, setText, kpi };

  render();
})();
