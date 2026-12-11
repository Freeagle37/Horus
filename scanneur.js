/* Horus — onglet « Scanneur » : coût des frais de tous vos placements (assurance vie, fonds euros,
 * PEA, compte-titres, ETF, fonds, PER, SCPI) sur 10 à 30 ans, et ce qu'il reste après impôts.
 * Module autonome : s'appuie sur window.Horus (app.js) et window.HORUS_FISCAL (fiscalite.js).
 * Ses styles sont injectés ici et limités à .scn pour ne pas toucher styles.css.
 */
(function () {
  'use strict';
  const HZ = window.Horus;
  if (!HZ) return;
  const st = document.createElement('style');
  st.id = 'scn-style';
  st.textContent = `
.scn .scn-muted { color: var(--muted); }
.scn .scn-small { font-size: 0.85rem; }
.scn .scn-num { font-variant-numeric: tabular-nums; }
.scn .scn-eyebrow { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); font-weight: 600; }


.scn .scn-controls { display: flex; flex-wrap: wrap; gap: 20px; background: var(--surface); border: 1px solid var(--border);
  border-radius: 14px; padding: 14px 18px; }
.scn .scn-ctrl { display: grid; gap: 4px; min-width: 200px; flex: 1; }
.scn .scn-ctrl label { font-size: 0.8rem; color: var(--muted); display: flex; justify-content: space-between; gap: 8px; }
.scn .scn-ctrl output { font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
.scn input[type=range] { width: 100%; accent-color: var(--brand); }

.scn .scn-kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 980px) { .scn .scn-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } .scn .scn-kpi.scn-hero { grid-column: 1 / -1; } }
.scn .scn-tax-ctrl { min-width: 160px; flex: 0 1 200px; }
.scn .scn-tax-ctrl select { width: 100%; }
.scn .scn-tbar { display: flex; gap: 2px; height: 12px; min-width: 120px; }
.scn .scn-tbar i { display: block; height: 100%; }
.scn .scn-tbar i:last-child { border-radius: 0 4px 4px 0; }
.scn #taxTable td.scn-bar { width: 30%; }
.scn #taxTable tr.scn-total td { font-weight: 600; border-bottom: none; }
.scn #taxTable td small { display: block; color: var(--muted); font-size: 0.75rem; }
.scn .scn-kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; display: grid; gap: 4px; align-content: start; }
.scn .scn-kpi .scn-v { font-family: inherit; font-size: 1.55rem; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; }
.scn .scn-kpi .scn-l { font-size: 0.8rem; color: var(--muted); }
.scn .scn-kpi.scn-hero { background: var(--brand); color: var(--surface); border-color: var(--brand); }
.scn .scn-kpi.scn-hero .scn-l { color: inherit; opacity: 0.85; }

.scn .panel { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px; display: grid; gap: 12px; min-width: 0; }
.scn .scn-panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 16px; align-items: baseline; }
.scn .scn-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 0.82rem; color: var(--muted); }
.scn .scn-legend span { display: inline-flex; align-items: center; gap: 6px; }
.scn .scn-sw { width: 14px; height: 4px; border-radius: 2px; display: inline-block; }
.scn .scn-sw.scn-box { height: 10px; width: 10px; border-radius: 3px; }
.scn .scn-sw.scn-dash { background: repeating-linear-gradient(90deg, var(--muted) 0 4px, transparent 4px 7px) !important; }
.scn .scn-chart { position: relative; width: 100%; min-width: 0; }
.scn .scn-chart svg { display: block; width: 100%; overflow: visible; }
.scn .scn-chart text { fill: var(--muted); font-size: 11px; font-family: inherit; font-variant-numeric: tabular-nums; }
.scn .scn-tip { position: absolute; pointer-events: none; background: var(--surface); border: 1px solid var(--border); border-radius: 10px;
  padding: 8px 10px; font-size: 0.8rem; box-shadow: 0 6px 24px rgba(10, 20, 50, 0.14); min-width: 180px; z-index: 5; }
.scn .scn-tip .scn-row { display: flex; justify-content: space-between; gap: 14px; align-items: center; }
.scn .scn-tip .scn-row b { font-variant-numeric: tabular-nums; font-weight: 600; }
.scn .scn-tip .scn-t { font-weight: 600; margin-bottom: 4px; }

.scn .scn-grid2 { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 16px; }
@media (max-width: 860px) { .scn .scn-grid2 { grid-template-columns: minmax(0, 1fr); } }

/* Placements */
.scn .scn-list { display: grid; gap: 14px; }
.scn .scn-card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 16px; display: grid; gap: 14px; min-width: 0; }
.scn .scn-card-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.scn .scn-card-head input.scn-name { font-family: inherit; font-weight: 600; font-size: 1rem; border: 1px solid transparent; background: transparent;
  color: var(--text); padding: 4px 6px; border-radius: 8px; flex: 1 1 180px; min-width: 0; }
.scn .scn-card-head input.scn-name:hover, .scn .scn-card-head input.scn-name:focus { border-color: var(--border); background: var(--surface-2); }
.scn select, .scn .scn-field input { font: inherit; color: var(--text); background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px; padding: 7px 9px; width: 100%; min-width: 0; }
.scn select { width: auto; max-width: 100%; }
.scn input:focus-visible, .scn select:focus-visible, .scn button:focus-visible, .scn summary:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.scn .scn-fields { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 12px; }
@media (max-width: 760px) { .scn .scn-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.scn .scn-field { display: grid; gap: 4px; align-content: end; }
.scn .scn-field label { font-size: 0.76rem; color: var(--muted); line-height: 1.3; }
.scn .scn-field .scn-unit { position: relative; }
.scn .scn-field .scn-unit input { padding-right: 34px; text-align: right; font-variant-numeric: tabular-nums; }
.scn .scn-field .scn-unit span { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); font-size: 0.8rem; color: var(--muted); pointer-events: none; }
.scn .scn-group-label { grid-column: 1 / -1; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); font-weight: 600; margin-top: 4px; }
.scn .scn-diag { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; padding-top: 12px; border-top: 1px dashed var(--border); }
.scn .scn-pill { display: inline-flex; align-items: center; gap: 6px; font-size: 0.78rem; font-weight: 600; padding: 3px 10px; border-radius: 999px; }
.scn .scn-pill.good { background: var(--good-bg); color: var(--good); }
.scn .scn-pill.warn { background: var(--warn-bg); color: var(--warn); }
.scn .scn-pill.bad { background: var(--bad-bg); color: var(--bad); }
.scn .scn-alerts { display: grid; gap: 6px; flex-basis: 100%; margin: 0; padding: 0; list-style: none; }
.scn .scn-alerts li { font-size: 0.85rem; display: flex; gap: 8px; align-items: baseline; }
.scn .scn-alerts li::before { content: "!"; flex: none; width: 16px; height: 16px; border-radius: 50%; display: inline-grid; place-items: center;
  font-size: 0.7rem; font-weight: 700; background: var(--warn-bg); color: var(--warn); }
.scn .scn-alerts li.bad::before { background: var(--bad-bg); color: var(--bad); }
.scn button { font: inherit; cursor: pointer; border-radius: 10px; }
.scn .scn-btn { background: var(--brand); color: var(--surface); border: none; padding: 9px 16px; font-weight: 600; }
.scn .scn-btn.ghost { background: transparent; color: var(--muted); border: 1px solid var(--border); padding: 6px 12px; font-weight: 500; }
.scn .scn-btn.ghost:hover { color: var(--bad); border-color: var(--bad); }
.scn .scn-add { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.scn .scn-banner { font-size: 0.85rem; background: var(--surface-2); border-radius: 10px; padding: 10px 14px; display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; }
.scn .scn-banner button { background: none; border: none; color: var(--brand); font-weight: 600; padding: 0; }

.scn details { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px 18px; }
.scn summary { cursor: pointer; font-family: inherit; font-weight: 600; }
.scn .scn-tablewrap { overflow-x: auto; margin-top: 12px; }
.scn table { border-collapse: collapse; width: 100%; font-size: 0.85rem; font-variant-numeric: tabular-nums; }
.scn th, .scn td { padding: 6px 10px; text-align: right; border-bottom: 1px solid var(--border); white-space: nowrap; }
.scn th:first-child, .scn td:first-child { text-align: left; }
.scn th { color: var(--muted); font-weight: 500; }
.scn .scn-hyp { display: grid; gap: 8px; margin-top: 12px; max-width: 75ch; }
.scn .scn-hyp li { margin-bottom: 4px; }
.scn .scn-tag { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent); border: 1px solid currentColor; border-radius: 6px; padding: 1px 6px; }
@media (prefers-reduced-motion: no-preference) { .scn .scn-kpi .scn-v { transition: color .2s; } }

.scn { --warn: #a86f00; --good-bg: color-mix(in srgb, var(--good) 14%, transparent); --warn-bg: color-mix(in srgb, var(--warn) 16%, transparent); --bad-bg: color-mix(in srgb, var(--bad) 14%, transparent); display: grid; gap: 22px; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .scn { --warn: #f0b43c; } }
:root[data-theme="dark"] .scn { --warn: #f0b43c; }
.scn h1, .scn .lead { margin: 0; }
.scn h2 { margin: 0; }
.scn .scn-det { margin-top: 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 12px 16px; }
.scn .scn-panel { padding: 16px; }
/* l'onglet Scanneur ajoute un 6e lien à la barre du bas */
.bottomnav { grid-template-columns: repeat(6, 1fr); }
.bottomnav a { font-size: .68rem; }
`;
  document.head.appendChild(st);
  const MARKUP = `
  <h1>Scanneur de frais</h1>
<p class="lead">Saisissez vos placements et leurs frais : assurance vie, fonds euros, PEA, compte-titres, PER, SCPI. Le scanneur calcule ce que ces frais vous coûtent sur la durée, intérêts composés compris, repère ceux qui sont plus chers que la moyenne et estime ce qu'il vous reste après impôts.</p>

  <div class="scn-controls" role="group" aria-label="Paramètres de la simulation">
    <div class="scn-ctrl">
      <label for="horizon">Durée de placement <output id="horizonOut" class="scn-num">20 ans</output></label>
      <input type="range" id="horizon" min="10" max="30" step="1" value="20">
    </div>
    <div class="scn-ctrl scn-tax-ctrl">
      <label for="tmi">Votre tranche d'imposition (TMI)</label>
      <select id="tmi"><option value="0">0 %</option><option value="11">11 %</option><option value="30" selected>30 %</option><option value="41">41 %</option><option value="45">45 %</option></select>
    </div>
    <div class="scn-ctrl scn-tax-ctrl">
      <label for="tmiR">TMI à la retraite (PER)</label>
      <select id="tmiR"><option value="0">0 %</option><option value="11">11 %</option><option value="30" selected>30 %</option><option value="41">41 %</option><option value="45">45 %</option></select>
    </div>
    <div class="scn-ctrl scn-tax-ctrl">
      <label for="couple">Situation</label>
      <select id="couple"><option value="0" selected>Personne seule</option><option value="1">Couple (imposition commune)</option></select>
    </div>
  </div>

  <section class="scn-kpis" aria-label="Synthèse">
    <div class="scn-kpi scn-hero"><span class="scn-l" id="kCostL">Coût total des frais sur 20 ans</span><span class="scn-v" id="kCost">–</span><span class="scn-l" id="kCostSub"></span></div>
    <div class="scn-kpi"><span class="scn-l">Capital final avec vos frais</span><span class="scn-v" id="kFinal">–</span><span class="scn-l" id="kFinalSub"></span></div>
    <div class="scn-kpi"><span class="scn-l">Part du capital perdue</span><span class="scn-v" id="kPct">–</span><span class="scn-l">par rapport à un placement sans frais</span></div>
    <div class="scn-kpi"><span class="scn-l">Économie possible avec des frais bas</span><span class="scn-v" id="kSave">–</span><span class="scn-l">voir la ligne verte du graphique</span></div>
    <div class="scn-kpi"><span class="scn-l">Ce qu'il vous reste après impôts</span><span class="scn-v" id="kNet">–</span><span class="scn-l" id="kNetSub"></span></div>
  </section>

  <div class="scn-grid2">
    <section class="panel" aria-labelledby="t1">
      <div class="scn-panel-head">
        <h2 id="t1">Évolution de votre patrimoine</h2>
      </div>
      <div class="scn-legend">
        <span><i class="scn-sw scn-dash"></i>Sans aucun frais</span>
        <span><i class="scn-sw" style="background:var(--s2)"></i>Avec des frais bas</span>
        <span><i class="scn-sw" style="background:var(--s1)"></i>Avec vos frais</span>
      </div>
      <div class="scn-chart" id="lineChart"></div>
    </section>
    <section class="panel" aria-labelledby="t2">
      <div class="scn-panel-head">
        <h2 id="t2">Coût par placement</h2>
      </div>
      <div class="scn-legend">
        <span><i class="scn-sw scn-box" style="background:var(--s1)"></i>Frais sur versements</span>
        <span><i class="scn-sw scn-box" style="background:var(--s2)"></i>Frais de l'enveloppe</span>
        <span><i class="scn-sw scn-box" style="background:var(--s3)"></i>Frais des supports</span>
        <span><i class="scn-sw scn-box" style="background:var(--s4)"></i>Frais fixes</span>
      </div>
      <div class="scn-chart" id="barChart"></div>
    </section>
  </div>

  <section class="panel" aria-labelledby="t4">
    <div class="scn-panel-head">
      <h2 id="t4">Ce qu'il vous reste après impôts</h2>
      <span class="scn-muted scn-small" id="taxNote"></span>
    </div>
    <div class="scn-legend">
      <span><i class="scn-sw scn-box" style="background:var(--s1)"></i>Capital net</span>
      <span><i class="scn-sw scn-box" style="background:var(--s3)"></i>Impôts et prélèvements sociaux</span>
      <span><i class="scn-sw scn-box" style="background:var(--s2)"></i>Avantage fiscal PER</span>
    </div>
    <div class="scn-tablewrap"><table id="taxTable"></table></div>
  </section>

  <section class="list-section" aria-labelledby="t3" style="display:grid; gap:14px;">
    <div class="scn-panel-head">
      <h2 id="t3">Vos placements</h2>
      <span class="scn-muted scn-small">Les champs se modifient directement, les résultats se mettent à jour.</span>
    </div>
    <div class="scn-banner" id="exampleBanner" hidden>
      <span><span class="scn-tag">Exemple</span>&nbsp; Ces placements sont des exemples. Modifiez-les ou remplacez-les par les vôtres.</span>
      <button type="button" id="clearAll">Tout effacer et partir de zéro</button>
    </div>
    <div class="scn-list" id="list"></div>
    <div class="scn-add">
      <label for="newType" class="scn-small scn-muted">Ajouter :</label>
      <select id="newType"></select>
      <button type="button" class="scn-btn" id="addBtn">Ajouter un placement</button>
    </div>
  </section>

  <details class="table scn-det">
    <summary>Tableau année par année</summary>
    <div class="scn-tablewrap"><table id="yearTable"></table></div>
  </details>

  <details class="table scn-det" open>
    <summary>Hypothèses de calcul</summary>
    <ul class="scn-hyp scn-small">
      <li><b>Le coût des frais</b> est la différence entre le capital obtenu sans aucun frais et le capital obtenu avec vos frais. Il comprend les frais payés et les gains que cet argent aurait produits s'il était resté investi.</li>
      <li><b>Le rendement</b> saisi est un rendement brut annuel moyen, avant frais. Il est supposé constant chaque année. Pour un fonds euros, ajoutez les frais de gestion au taux servi annoncé, car celui-ci est déjà net de frais : le scanneur affiche le taux servi équivalent. Pour une SCPI, ajoutez de même la commission de gestion au taux de distribution.</li>
      <li><b>SCPI</b> : les loyers sont supposés réinvestis et le prix des parts stable. Il n'y a pas de comparaison « frais bas » pour les SCPI, car les SCPI sans frais d'entrée compensent souvent par des frais de gestion plus élevés.</li>
      <li><b>Fiscalité</b> : les impôts sont estimés pour un retrait total à la fin de la durée choisie, selon les règles de 2026. Compte-titres : prélèvement forfaitaire de 12,8 % plus 18,6 % de prélèvements sociaux sur les gains. PEA de plus de 5 ans : prélèvements sociaux seulement, à 17,2 % sur les gains acquis avant le 1er janvier 2026 (à saisir dans le placement) et à 18,6 % sur les gains acquis depuis. Les taux historiques des gains d'avant 2018 ne sont pas simulés. Assurance vie de plus de 8 ans : 17,2 % de prélèvements sociaux, puis abattement de 4 600 € (9 200 € pour un couple) et 7,5 % d'impôt sur le reste des gains, 12,8 % pour la part des versements au-delà de 150 000 €. Fonds euros : prélèvements sociaux prélevés chaque année.</li>
      <li><b>PER</b> : les versements sont supposés déduits du revenu imposable, dans la limite du plafond, à votre TMI actuelle. À la sortie en capital, les versements sont imposés à votre TMI à la retraite et les gains au prélèvement forfaitaire. L'économie d'impôt n'est pas réinvestie.</li>
      <li><b>SCPI détenues en direct</b> : les loyers sont imposés chaque année à votre TMI plus 17,2 % de prélèvements sociaux (régime réel, sans charges déductibles).</li>
      <li><b>Taux à vérifier</b> : le taux de 18,6 % des prélèvements sociaux sur les revenus du capital vient de la loi de financement de la Sécurité sociale pour 2026. L'assurance vie et les revenus fonciers restent à 17,2 %. L'option pour le barème progressif n'est pas simulée.</li>
      <li><b>Le calcul est mensuel.</b> Les versements arrivent en début de mois, les frais en pourcentage sont prélevés chaque mois sur l'encours, les frais fixes une fois par an.</li>
      <li><b>Le capital déjà placé</b> ne supporte pas de frais d'entrée. Seuls les nouveaux versements en supportent.</li>
      <li><b>« Frais bas »</b> correspond à une référence de marché : assurance vie en ligne à 0,5 % par an avec des ETF à 0,2 %, PEA ou compte-titres en ligne avec 0,1 % de courtage et des ETF à 0,2 %. Si vos frais sont déjà plus bas, ils sont conservés.</li>
      <li><b>Les frais par défaut</b> de chaque type de placement sont des ordres de grandeur courants en France en 2026, pas les tarifs d'un établissement précis. Vérifiez-les dans le document d'informations clés (DIC) et les conditions tarifaires de votre contrat.</li>
      <li><b>Ne sont pas pris en compte</b> : inflation, plafond de déduction du PER, droits de succession, frais d'arbitrage, frais de transfert, et la variabilité réelle des marchés.</li>
      <li>Vos saisies restent dans ce navigateur. Cet outil est pédagogique et ne constitue pas un conseil en investissement.</li>
    </ul>
  </details>`;

  function viewScanneur(root) {
  root.innerHTML = '<div class="scn">' + MARKUP + '</div>';

  // ---------- Référentiel ----------
  const TYPES = {
    av_banque:  { label: "Assurance vie (banque, réseau)", env: "av",  entree: 3,   gestion: 0.85, support: 1.8, fixe: 0,  rendement: 5 },
    av_ligne:   { label: "Assurance vie en ligne",         env: "av",  entree: 0,   gestion: 0.5,  support: 0.3, fixe: 0,  rendement: 5 },
    pea_banque: { label: "PEA (banque, réseau)",           env: "pea", entree: 0.5, gestion: 0.2,  support: 1.6, fixe: 30, rendement: 6 },
    pea_ligne:  { label: "PEA en ligne (ETF)",             env: "pea", entree: 0.1, gestion: 0,    support: 0.25,fixe: 0,  rendement: 6 },
    cto:        { label: "Compte-titres",                  env: "cto", entree: 0.3, gestion: 0,    support: 0.4, fixe: 0,  rendement: 6 },
    etf:        { label: "ETF (hors enveloppe)",           env: "cto", entree: 0.1, gestion: 0,    support: 0.2, fixe: 0,  rendement: 6 },
    fonds:      { label: "Fonds actif (OPCVM)",            env: "cto", entree: 2,   gestion: 0,    support: 1.9, fixe: 0,  rendement: 6 },
    euros:      { label: "Fonds euros (assurance vie)",    env: "av",  euro: true, entree: 2, gestion: 0.7, support: 0, fixe: 0, rendement: 3.2 },
    per_banque: { label: "PER (banque, assureur)",         env: "per", entree: 2.5, gestion: 0.8,  support: 1.6, fixe: 0,  rendement: 5 },
    per_ligne:  { label: "PER en ligne",                   env: "per", entree: 0,   gestion: 0.5,  support: 0.3, fixe: 0,  rendement: 5 },
    scpi:       { label: "SCPI (en direct)",               env: "scpi", entree: 10, gestion: 0.6,  support: 0,   fixe: 0,  rendement: 5.2 },
    autre:      { label: "Autre placement",                env: "autre", entree: 0, gestion: 0,    support: 0,   fixe: 0,  rendement: 4 }
  };
  const F = Object.assign({ PS: 0.186, PS_AV: 0.172, PS_PEA_AVANT_2026: 0.172, IR_PFU: 0.128, IR_AV8: 0.075, ABAT_AV_SEUL: 4600, AV_SEUIL_PRIMES: 150000 }, window.HORUS_FISCAL || {});
  const TAX = { ps: F.PS, psPeaAvant: F.PS_PEA_AVANT_2026, psAV: F.PS_AV, psFoncier: F.PS_AV, pfu: F.IR_PFU, av8: F.IR_AV8, avAbatt: F.ABAT_AV_SEUL, avSeuil: F.AV_SEUIL_PRIMES };
  const LOW = {
    av:  { entree: 0,   gestion: 0.5, support: 0.2, fixe: 0 },
    per: { entree: 0,   gestion: 0.5, support: 0.2, fixe: 0 },
    scpi: null,
    pea: { entree: 0.1, gestion: 0,   support: 0.2, fixe: 0 },
    cto: { entree: 0.1, gestion: 0,   support: 0.2, fixe: 0 },
    autre: null
  };
  const FEE_KEYS = ["entree", "gestion", "support", "fixe"];
  const FEE_COLORS = { entree: "var(--s1)", gestion: "var(--s2)", support: "var(--s3)", fixe: "var(--s4)" };
  const FEE_LABELS = { entree: "Frais sur versements", gestion: "Frais de l'enveloppe", support: "Frais des supports", fixe: "Frais fixes" };

  const EXAMPLES = [
    { name: "Assurance vie de ma banque", type: "av_banque", capital: 25000, mensuel: 150, rendement: 5, entree: 3, gestion: 0.85, support: 1.8, fixe: 0 },
    { name: "PEA", type: "pea_banque", capital: 12000, mensuel: 200, rendement: 6, entree: 0.5, gestion: 0.2, support: 1.6, fixe: 30, gainsAvant2026: 3000 },
    { name: "ETF Monde (compte-titres)", type: "etf", capital: 5000, mensuel: 100, rendement: 6, entree: 0.1, gestion: 0, support: 0.2, fixe: 0 },
    { name: "Fonds euros", type: "euros", capital: 20000, mensuel: 100, rendement: 3.2, entree: 2, gestion: 0.7, support: 0, fixe: 0 },
    { name: "PER", type: "per_banque", capital: 8000, mensuel: 150, rendement: 5, entree: 2.5, gestion: 0.8, support: 1.6, fixe: 0 },
    { name: "SCPI", type: "scpi", capital: 10000, mensuel: 100, rendement: 5.2, entree: 10, gestion: 0.6, support: 0, fixe: 0 }
  ];

  // ---------- État ----------
  const STORE = "horus:scanneur";
  let uid = 1;
  const withId = p => Object.assign({ id: "p" + (uid++) }, p);
  let state = { horizon: 20, items: EXAMPLES.map(withId), example: true };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || "null");
    if (saved && Array.isArray(saved.items)) {
      state = { horizon: saved.horizon || 20, items: saved.items.map(withId), example: !!saved.example };
    }
  } catch (e) {}
  state.tax = { tmi: 30, tmiR: 30, couple: false };
  try { const t = JSON.parse(localStorage.getItem(STORE) || "null"); if (t && t.tax) state.tax = Object.assign(state.tax, t.tax); } catch (e) {}
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ horizon: state.horizon, example: state.example, tax: state.tax, items: state.items.map(({ id, ...r }) => r) })); } catch (e) {} };

  // ---------- Fiscalité (retrait total à l'horizon) ----------
  function taxes(rows, H) {
    const tmi = state.tax.tmi / 100, tmiR = state.tax.tmiR / 100, k = state.tax.couple ? 2 : 1;
    let avGains = 0, avPrimes = 0;
    for (const r of rows) {
      const p = r.p, t = TYPES[p.type] || TYPES.autre, V = r.end.V, inv = r.end.inv;
      const gains = Math.max(0, V - inv);
      r.tax = 0; r.saving = 0; r.avGains = 0; r.regime = "";
      if (t.env === "pea") {
        // Gains acquis avant le 01/01/2026 : ancien taux ; gains acquis ensuite : taux actuel
        const avant = Math.min(gains, Math.max(0, +p.gainsAvant2026 || 0));
        r.tax = avant * TAX.psPeaAvant + (gains - avant) * TAX.ps;
        r.regime = avant > 0 ? `PEA : ${fr(+(TAX.psPeaAvant * 100).toFixed(1))} % sur ${eur(avant)} de gains d'avant 2026, ${fr(+(TAX.ps * 100).toFixed(1))} % sur le reste` : "PEA : prélèvements sociaux seuls";
      }
      else if (t.env === "av") {
        if (t.euro) {
          const n = simulate(p, p, H, TAX.psAV).years[H].V;
          r.tax = V - n; r.avGains = Math.max(0, n - inv);
          r.regime = "Fonds euros : prélèvements sociaux chaque année";
        } else { r.tax = gains * TAX.psAV; r.avGains = gains; r.regime = "Assurance vie de plus de 8 ans"; }
        avGains += r.avGains; avPrimes += inv;
      }
      else if (t.env === "per") {
        r.tax = Math.min(V, inv) * tmiR + gains * (TAX.pfu + TAX.ps);
        r.saving = (+p.mensuel || 0) * 12 * H * tmi;
        r.regime = "PER : sortie en capital";
      }
      else if (t.env === "scpi") {
        const n = simulate(p, p, H, tmi + TAX.psFoncier).years[H].V;
        r.tax = V - n; r.regime = "Loyers imposés chaque année";
      }
      else { r.tax = gains * (TAX.pfu + TAX.ps); r.regime = "Prélèvement forfaitaire de " + fr(+((TAX.pfu + TAX.ps) * 100).toFixed(1)) + " %"; }
    }
    if (avGains > 0) {
      const seuil = TAX.avSeuil * k;
      const rate = avPrimes <= seuil ? TAX.av8 : (TAX.av8 * seuil + TAX.pfu * (avPrimes - seuil)) / avPrimes;
      const ir = Math.max(0, avGains - TAX.avAbatt * k) * rate;
      for (const r of rows) if (r.avGains > 0) r.tax += ir * (r.avGains / avGains);
    }
    for (const r of rows) r.net = r.end.V - r.tax + r.saving;
    return rows;
  }
  function drawTax(rows, H) {
    const tot = rows.reduce((a, r) => ({ V: a.V + r.end.V, tax: a.tax + r.tax, saving: a.saving + r.saving, net: a.net + r.net }), { V: 0, tax: 0, saving: 0, net: 0 });
    const maxW = Math.max(1, ...rows.map(r => r.end.V + r.saving));
    const bar = r => {
      const net = Math.max(0, r.end.V - r.tax);
      return `<div class="scn-tbar" role="img" aria-label="Net ${eur(r.net)}, impôts ${eur(r.tax)}">` +
        `<i style="width:${net / maxW * 100}%;background:var(--s1)"></i>` +
        (r.tax > 0.5 ? `<i style="width:${r.tax / maxW * 100}%;background:var(--s3)"></i>` : "") +
        (r.saving > 0.5 ? `<i style="width:${r.saving / maxW * 100}%;background:var(--s2)"></i>` : "") + `</div>`;
    };
    $("taxTable").innerHTML = `<thead><tr><th>Placement</th><th>Capital à ${H} ans</th><th>Impôts estimés</th><th>Avantage fiscal</th><th>Net pour vous</th><th></th></tr></thead><tbody>` +
      rows.map(r => `<tr><td>${esc(r.name)}<small>${r.regime}</small></td><td>${eur(r.end.V)}</td><td>− ${eur(r.tax)}</td><td>${r.saving > 0.5 ? "+ " + eur(r.saving) : "–"}</td><td><b>${eur(r.net)}</b></td><td class="scn-bar">${bar(r)}</td></tr>`).join("") +
      (rows.length > 1 ? `<tr class="scn-total"><td>Total</td><td>${eur(tot.V)}</td><td>− ${eur(tot.tax)}</td><td>${tot.saving > 0.5 ? "+ " + eur(tot.saving) : "–"}</td><td>${eur(tot.net)}</td><td></td></tr>` : "") + "</tbody>";
    $("taxNote").textContent = `Retrait total dans ${H} ans · TMI ${state.tax.tmi} %`;
    return tot;
  }

  // ---------- Calcul ----------
  function simulate(p, f, H, drag) {
    drag = drag || 0;
    const r = (+p.rendement || 0) / 100;
    const rm = Math.pow(1 + r, 1 / 12) - 1;
    const g = Math.max(0, +f.gestion || 0), s = Math.max(0, +f.support || 0);
    const pct = Math.min(0.99, (g + s) / 100);
    const fm = 1 - Math.pow(1 - pct, 1 / 12);
    const share = g + s > 0 ? g / (g + s) : 0;
    const entree = Math.max(0, +f.entree || 0) / 100, fixe = Math.max(0, +f.fixe || 0);
    const c = Math.max(0, +p.mensuel || 0);
    let V = Math.max(0, +p.capital || 0), B = V, inv = V;
    const D = { entree: 0, gestion: 0, support: 0, fixe: 0 }, paid = { entree: 0, gestion: 0, support: 0, fixe: 0 };
    const years = [{ V, B, inv }];
    for (let y = 1; y <= H; y++) {
      for (let m = 1; m <= 12; m++) {
        const e = c * entree;
        V += c - e; B += c; inv += c;
        D.entree += e; paid.entree += e;
        const before = V;
        V *= 1 + rm; B *= 1 + rm;
        for (const k of FEE_KEYS) D[k] *= 1 + rm;
        const fee = V * fm;
        V -= fee;
        D.gestion += fee * share; D.support += fee * (1 - share);
        paid.gestion += fee * share; paid.support += fee * (1 - share);
        if (drag > 0 && V > before) V -= (V - before) * drag; // impôt annuel sur les revenus (SCPI, fonds euros)
        if (m === 12 && fixe > 0) { const fx = Math.min(fixe, V); V -= fx; D.fixe += fx; paid.fixe += fx; }
      }
      years.push({ V, B, inv });
    }
    return { years, D, paid };
  }
  const lowFees = p => {
    const env = (TYPES[p.type] || TYPES.autre).env, L = LOW[env];
    if (!L) return p;
    const o = {}; for (const k of FEE_KEYS) o[k] = Math.min(+p[k] || 0, L[k]); return o;
  };

  function annualPct(p) {
    const base = Math.max(1, (+p.capital || 0) + (+p.mensuel || 0) * 6);
    // frais d'entrée étalés sur 10 ans pour comparer les placements entre eux
    return (+p.gestion || 0) + (+p.support || 0) + ((+p.fixe || 0) / base) * 100 + (+p.entree || 0) / 10;
  }
  function diagnose(p) {
    const env = (TYPES[p.type] || TYPES.autre).env, out = [];
    const e = +p.entree || 0, g = +p.gestion || 0, s = +p.support || 0, fx = +p.fixe || 0;
    if (env === "av") {
      if (e > 1) out.push(["warn", `Frais sur versements de ${fr(e)} % : ils se négocient souvent, et les contrats en ligne n'en prennent aucun.`]);
      if (g > 0.75) out.push(["warn", `Frais de gestion de ${fr(g)} % par an : les contrats en ligne sont autour de 0,5 %.`]);
    }
    if (env === "pea") {
      if (e > 1.2) out.push(["bad", `Courtage de ${fr(e)} % : au-dessus du plafond légal du PEA (1,2 % au guichet, 0,5 % en ligne).`]);
      else if (e > 0.5) out.push(["warn", `Courtage de ${fr(e)} % : au-dessus du plafond légal de 0,5 % pour un ordre passé en ligne.`]);
      const garde = g + (fx / Math.max(1, +p.capital || 0)) * 100;
      if (garde > 0.4) out.push(["bad", `Droits de garde d'environ ${fr(garde)} % par an : le plafond légal du PEA est 0,4 % de l'encours.`]);
    }
    if (env === "per") {
      if (e > 1) out.push(["warn", `Frais sur versements de ${fr(e)} % : de nombreux PER en ligne n'en prennent aucun.`]);
      if (g > 0.7) out.push(["warn", `Frais de gestion de ${fr(g)} % par an : les PER en ligne sont autour de 0,5 %.`]);
    }
    if (env === "scpi" && e > 0) {
      const net = Math.max(0.1, (+p.rendement || 0) - g);
      out.push([e > 8 ? "bad" : "warn", `Frais de souscription de ${fr(e)} % : il faut environ ${fr(+(e / net).toFixed(1))} ans de loyers pour les rembourser. Prévoyez de garder les parts au moins 8 à 10 ans.`]);
    }
    if (s > 1.2) out.push(["warn", `Frais des supports de ${fr(s)} % par an : un ETF sur le même marché coûte en général entre 0,1 et 0,4 %.`]);
    return out;
  }
  function level(pctY) {
    if (pctY <= 0.6) return ["good", "Frais faibles"];
    if (pctY <= 1.5) return ["warn", "Frais moyens"];
    return ["bad", "Frais élevés"];
  }

  // ---------- Formats ----------
  const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
  const eur = v => nf0.format(Math.round(v)) + " €";
  const fr = v => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(v);
  const compact = v => {
    const a = Math.abs(v);
    if (a >= 1e6) return fr(+(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)) + " M€";
    if (a >= 1e3) return nf0.format(Math.round(v / 1e3)) + " k€";
    return nf0.format(v) + " €";
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------- Saisie ----------
  const $ = id => document.getElementById(id);
  const typeOptions = sel => Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${k === sel ? " selected" : ""}>${t.label}</option>`).join("");
  $("newType").innerHTML = typeOptions("av_ligne");

  const FIELDS = [
    ["group", "Montants"],
    ["capital", "Capital déjà placé", "€", 100],
    ["mensuel", "Versement mensuel", "€", 10],
    ["rendement", "Rendement brut annuel", "%", 0.1],
    ["group", "Frais"],
    ["entree", "Frais sur versements (entrée, courtage)", "%", 0.1],
    ["gestion", "Frais annuels de l'enveloppe (gestion, garde)", "%", 0.05],
    ["support", "Frais courants des supports (fonds, ETF)", "%", 0.05],
    ["fixe", "Frais fixes par an", "€", 1],
    ["group", "Fiscalité", "pea"],
    ["gainsAvant2026", "Gains déjà acquis au 1er janvier 2026 (si votre PEA est plus ancien)", "€", 100, "pea"]
  ];
  function cardHTML(p) {
    const env = (TYPES[p.type] || TYPES.autre).env;
    const fields = FIELDS.filter(f => !f[f[0] === "group" ? 2 : 4] || f[f[0] === "group" ? 2 : 4] === env).map(f => {
      if (f[0] === "group") return `<div class="scn-group-label">${f[1]}</div>`;
      const [k, label, unit, step] = f, id = `${p.id}-${k}`;
      return `<div class="scn-field"><label for="${id}">${label}</label><div class="scn-unit"><input id="${id}" data-k="${k}" type="number" inputmode="decimal" min="0" step="${step}" value="${p[k] || 0}"><span>${unit}</span></div></div>`;
    }).join("");
    return `<article class="scn-card" data-id="${p.id}">
      <div class="scn-card-head">
        <input class="scn-name" id="${p.id}-name" data-k="name" value="${esc(p.name)}" aria-label="Nom du placement">
        <select id="${p.id}-type" data-k="type" aria-label="Type de placement">${typeOptions(p.type)}</select>
        <button type="button" class="scn-btn ghost" data-act="del" aria-label="Supprimer ${esc(p.name)}">Supprimer</button>
      </div>
      <div class="scn-fields">${fields}</div>
      <div class="scn-diag" id="${p.id}-diag"></div>
    </article>`;
  }
  function renderList() {
    $("list").innerHTML = state.items.length ? state.items.map(cardHTML).join("") :
      `<div class="scn-card"><p class="scn-muted">Aucun placement. Choisissez un type ci-dessous puis « Ajouter un placement ».</p></div>`;
    $("exampleBanner").hidden = !state.example;
  }

  $("list").addEventListener("input", ev => {
    const el = ev.target, card = el.closest(".scn-card"); if (!card || !el.dataset.k) return;
    const p = state.items.find(x => x.id === card.dataset.id); if (!p) return;
    const k = el.dataset.k;
    if (k === "type") {
      const t = TYPES[el.value]; p.type = el.value;
      for (const f of FEE_KEYS) p[f] = t[f];
      renderList();
    } else if (k === "name") p.name = el.value;
    else p[k] = el.value === "" ? 0 : Math.max(0, parseFloat(el.value) || 0);
    state.example = false; $("exampleBanner").hidden = true;
    save(); update();
  });
  $("list").addEventListener("click", ev => {
    const b = ev.target.closest("[data-act=del]"); if (!b) return;
    const id = b.closest(".scn-card").dataset.id;
    state.items = state.items.filter(x => x.id !== id); state.example = false;
    save(); renderList(); update();
  });
  $("addBtn").addEventListener("click", () => {
    const k = $("newType").value, t = TYPES[k];
    const p = withId({ name: t.label, type: k, capital: 10000, mensuel: 100, rendement: t.rendement, entree: t.entree, gestion: t.gestion, support: t.support, fixe: t.fixe });
    if (state.example) { state.items = []; state.example = false; }
    state.items.push(p); save(); renderList(); update();
    const n = $(p.id + "-name"); if (n) { n.focus(); n.select(); }
  });
  $("clearAll").addEventListener("click", () => { state.items = []; state.example = false; save(); renderList(); update(); });
  $("tmi").value = state.tax.tmi; $("tmiR").value = state.tax.tmiR; $("couple").value = state.tax.couple ? "1" : "0";
  $("tmi").addEventListener("change", e => { state.tax.tmi = +e.target.value; save(); update(); });
  $("tmiR").addEventListener("change", e => { state.tax.tmiR = +e.target.value; save(); update(); });
  $("couple").addEventListener("change", e => { state.tax.couple = e.target.value === "1"; save(); update(); });
  $("horizon").value = state.horizon;
  $("horizon").addEventListener("input", e => { state.horizon = +e.target.value; save(); update(); });

  // ---------- Graphiques ----------
  function niceStep(max, n) {
    const raw = max / n, mag = Math.pow(10, Math.floor(Math.log10(raw || 1))), r = raw / mag;
    return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
  }
  let lastRes = null;
  function drawLine(res) {
    const box = $("lineChart"), W = Math.max(280, box.clientWidth), Hh = W < 500 ? 240 : 300;
    const m = { t: 10, r: 16, b: 26, l: 52 }, iw = W - m.l - m.r, ih = Hh - m.t - m.b, N = res.agg.length - 1;
    const maxV = Math.max(1, ...res.agg.map(a => a.B));
    const step = niceStep(maxV, 4), top = Math.ceil(maxV / step) * step;
    const x = i => m.l + (N ? (i / N) * iw : 0), y = v => m.t + ih - (v / top) * ih;
    const path = key => res.agg.map((a, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(a[key]).toFixed(1)}`).join("");
    const area = "M" + res.agg.map((a, i) => `${x(i).toFixed(1)},${y(a.B).toFixed(1)}`).join("L") + "L" +
      res.agg.slice().reverse().map((a, j) => `${x(N - j).toFixed(1)},${y(a.V).toFixed(1)}`).join("L") + "Z";
    let grid = "";
    for (let v = 0; v <= top + 1e-6; v += step) grid += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)" stroke-width="1"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`;
    const xs = N <= 15 ? 5 : 5; let xt = "";
    for (let i = 0; i <= N; i += xs) xt += `<text x="${x(i)}" y="${Hh - 6}" text-anchor="middle">${i === 0 ? "Auj." : i + " ans"}</text>`;
    if (N % xs) xt += `<text x="${x(N)}" y="${Hh - 6}" text-anchor="end">${N} ans</text>`;
    const last = res.agg[N];
    box.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" height="${Hh}" role="img" aria-label="Évolution du patrimoine avec et sans frais sur ${N} ans">
      ${grid}${xt}
      <path d="${area}" fill="var(--s3)" fill-opacity="0.12"/>
      <path d="${path("B")}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="5 4"/>
      <path d="${path("L")}" fill="none" stroke="var(--s2)" stroke-width="2"/>
      <path d="${path("V")}" fill="none" stroke="var(--s1)" stroke-width="2.5"/>
      <circle cx="${x(N)}" cy="${y(last.V)}" r="4.5" fill="var(--s1)" stroke="var(--surface)" stroke-width="2"/>
      <g id="hov" style="display:none"><line id="hl" y1="${m.t}" y2="${m.t + ih}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3"/>
        <circle id="hb" r="4" fill="var(--muted)" stroke="var(--surface)" stroke-width="2"/><circle id="hlo" r="4" fill="var(--s2)" stroke="var(--surface)" stroke-width="2"/><circle id="hv" r="4.5" fill="var(--s1)" stroke="var(--surface)" stroke-width="2"/></g>
      <rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" id="hit"/>
    </svg><div class="scn-tip" id="ltip" hidden></div>`;
    const svg = box.querySelector("svg"), tip = $("ltip"), hov = svg.querySelector("#hov");
    const show = ev => {
      const r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) * (W / r.width);
      const i = Math.max(0, Math.min(N, Math.round(((px - m.l) / iw) * N))), a = res.agg[i];
      hov.style.display = ""; const X = x(i);
      svg.querySelector("#hl").setAttribute("x1", X); svg.querySelector("#hl").setAttribute("x2", X);
      [["#hb", a.B], ["#hlo", a.L], ["#hv", a.V]].forEach(([s, v]) => { const c = svg.querySelector(s); c.setAttribute("cx", X); c.setAttribute("cy", y(v)); });
      tip.hidden = false;
      tip.innerHTML = `<div class="scn-t">${i === 0 ? "Aujourd'hui" : "Dans " + i + " an" + (i > 1 ? "s" : "")}</div>
        <div class="scn-row"><span>Sans frais</span><b>${eur(a.B)}</b></div>
        <div class="scn-row"><span>Frais bas</span><b>${eur(a.L)}</b></div>
        <div class="scn-row"><span>Vos frais</span><b>${eur(a.V)}</b></div>
        <div class="scn-row"><span>Coût des frais</span><b>${eur(a.B - a.V)}</b></div>
        <div class="scn-row scn-muted"><span>Total versé</span><b>${eur(a.inv)}</b></div>`;
      const sx = X * (r.width / W), tw = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(0, sx + 14 + tw > r.width ? sx - tw - 14 : sx + 14), Math.max(0, r.width - tw)) + "px";
      tip.style.top = "8px";
    };
    svg.querySelector("#hit").addEventListener("pointermove", show);
    svg.querySelector("#hit").addEventListener("pointerdown", show);
    svg.querySelector("#hit").addEventListener("pointerleave", () => { hov.style.display = "none"; tip.hidden = true; });
  }

  function drawBars(res) {
    const box = $("barChart"), W = Math.max(260, box.clientWidth);
    const rows = res.per.filter(r => r.cost > 0.5).sort((a, b) => b.cost - a.cost);
    if (!rows.length) { box.innerHTML = `<p class="scn-muted scn-small">Aucun frais à afficher pour le moment.</p>`; return; }
    const rowH = 54, Hh = rows.length * rowH + 6, lblW = 0, valW = 0;
    const maxC = Math.max(...rows.map(r => r.cost)), iw = W - 8;
    let g = "";
    rows.forEach((r, i) => {
      const y0 = i * rowH + 22;
      g += `<text x="0" y="${y0 - 7}" style="fill:var(--text);font-size:12.5px">${esc(r.name)}</text>`;
      g += `<text x="${W}" y="${y0 - 7}" text-anchor="end" style="fill:var(--text);font-size:12.5px;font-weight:600">${eur(r.cost)}</text>`;
      let xx = 0; const segs = FEE_KEYS.filter(k => r.D[k] > 0.5);
      segs.forEach((k, j) => {
        const w = (r.D[k] / maxC) * iw, gap = j < segs.length - 1 ? 2 : 0, wd = Math.max(1, w - gap);
        const isLast = j === segs.length - 1;
        const rx = isLast && wd > 8 ? 4 : 0;
        g += `<path data-row="${i}" data-k="${k}" d="${isLast ? `M${xx},${y0}h${wd - rx}a${rx},${rx} 0 0 1 ${rx},${rx}v${16 - 2 * rx}a${rx},${rx} 0 0 1 -${rx},${rx}h-${wd - rx}z` : `M${xx},${y0}h${wd}v16h-${wd}z`}" fill="${FEE_COLORS[k]}"/>`;
        xx += w;
      });
      g += `<rect data-row="${i}" x="0" y="${y0 - 20}" width="${W}" height="${rowH - 6}" fill="transparent"/>`;
    });
    box.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" height="${Hh}" role="img" aria-label="Coût des frais par placement">${g}</svg><div class="scn-tip" id="btip" hidden></div>`;
    const svg = box.querySelector("svg"), tip = $("btip");
    svg.addEventListener("pointermove", ev => {
      const t = ev.target.closest("[data-row]"); if (!t) { tip.hidden = true; return; }
      const r = rows[+t.dataset.row];
      tip.innerHTML = `<div class="scn-t">${esc(r.name)}</div>` + FEE_KEYS.filter(k => r.D[k] > 0.5).map(k =>
        `<div class="scn-row"><span><i class="scn-sw scn-box" style="background:${FEE_COLORS[k]}"></i> ${FEE_LABELS[k]}</span><b>${eur(r.D[k])}</b></div>`).join("") +
        `<div class="scn-row scn-muted"><span>dont frais payés</span><b>${eur(r.paidT)}</b></div><div class="scn-row scn-muted"><span>dont gains perdus</span><b>${eur(r.cost - r.paidT)}</b></div>`;
      tip.hidden = false;
      const bb = svg.getBoundingClientRect(), tw = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(0, ev.clientX - bb.left + 12), Math.max(0, bb.width - tw)) + "px";
      tip.style.top = ((+t.dataset.row) * rowH + 46) * (bb.width / W) + "px";
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; });
  }

  // ---------- Mise à jour ----------
  function update() {
    const H = state.horizon;
    $("horizonOut").textContent = H + " ans";
    $("kCostL").textContent = `Coût total des frais sur ${H} ans`;
    const agg = Array.from({ length: H + 1 }, () => ({ V: 0, B: 0, L: 0, inv: 0 }));
    const per = [];
    let paidAll = 0;
    for (const p of state.items) {
      const s = simulate(p, p, H), lo = simulate(p, lowFees(p), H);
      s.years.forEach((yv, i) => { agg[i].V += yv.V; agg[i].B += yv.B; agg[i].inv += yv.inv; agg[i].L += lo.years[i].V; });
      const end = s.years[H], cost = end.B - end.V, paidT = FEE_KEYS.reduce((t, k) => t + s.paid[k], 0);
      paidAll += paidT;
      per.push({ p, id: p.id, name: p.name || "Sans nom", cost, D: s.D, paidT, end, save: lo.years[H].V - end.V });
      // Diagnostic de la carte
      const d = $(p.id + "-diag");
      if (d) {
        const pa = annualPct(p), [cls, lab] = level(pa), al = diagnose(p);
        d.innerHTML = `<span class="scn-pill ${cls}">${lab} · ${fr(+pa.toFixed(2))} %/an</span>
          <span class="scn-small">Coût sur ${H} ans : <b class="scn-num">${eur(cost)}</b>${end.B > 0 ? ` <span class="scn-muted">(${fr(+(cost / end.B * 100).toFixed(1))} % du capital)</span>` : ""}</span>
          ${(TYPES[p.type] || {}).euro ? `<span class="scn-small scn-muted">Taux servi équivalent : ${fr(+((+p.rendement || 0) - (+p.gestion || 0)).toFixed(2))} %</span>` : ""}
          <span class="scn-small" id="${p.id}-net"></span>
          ${lo.years[H].V - end.V > 50 ? `<span class="scn-small">Avec des frais bas : <b class="scn-num">+${eur(lo.years[H].V - end.V)}</b></span>` : ""}
          ${al.length ? `<ul class="scn-alerts">${al.map(a => `<li class="${a[0]}">${a[1]}</li>`).join("")}</ul>` : ""}`;
      }
    }
    const last = agg[H], cost = last.B - last.V;
    $("kCost").textContent = eur(cost);
    $("kCostSub").textContent = cost > 0 ? `dont ${eur(paidAll)} de frais payés et ${eur(cost - paidAll)} de gains perdus` : "";
    $("kFinal").textContent = eur(last.V);
    $("kFinalSub").textContent = `pour ${eur(last.inv)} versés au total`;
    $("kPct").textContent = last.B > 0 ? fr(+(cost / last.B * 100).toFixed(1)) + " %" : "–";
    $("kSave").textContent = eur(Math.max(0, last.L - last.V));
    taxes(per, H);
    const tt = drawTax(per, H);
    for (const r of per) { const el = $(r.id + "-net"); if (el) el.innerHTML = `Net d'impôts : <b class="scn-num">${eur(r.net)}</b>`; }
    $("kNet").textContent = eur(tt.net);
    $("kNetSub").textContent = tt.saving > 0.5 ? `après ${eur(tt.tax)} d'impôts, avantage PER de ${eur(tt.saving)} inclus` : `après ${eur(tt.tax)} d'impôts et prélèvements sociaux`;
    lastRes = { agg, per };
    drawLine(lastRes); drawBars(lastRes);
    // Tableau
    $("yearTable").innerHTML = `<thead><tr><th>Année</th><th>Total versé</th><th>Sans frais</th><th>Frais bas</th><th>Vos frais</th><th>Coût cumulé des frais</th></tr></thead><tbody>` +
      agg.map((a, i) => `<tr><td>${i === 0 ? "Aujourd'hui" : i}</td><td>${eur(a.inv)}</td><td>${eur(a.B)}</td><td>${eur(a.L)}</td><td>${eur(a.V)}</td><td>${eur(a.B - a.V)}</td></tr>`).join("") + "</tbody>";
  }

  renderList(); update();
  let rt; if (window.__scnRO) window.__scnRO.disconnect();
  const ro = window.__scnRO = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => lastRes && document.getElementById("lineChart") && (drawLine(lastRes), drawBars(lastRes)), 80); });
  ro.observe($("lineChart")); ro.observe($("barChart"));

  }

  HZ.ROUTES.scanneur = viewScanneur;
  // Carte « Scanneur de frais » sur l'accueil et la page Simulateurs
  ['', 'simulateurs'].forEach((r) => {
    const orig = HZ.ROUTES[r];
    if (!orig) return;
    HZ.ROUTES[r] = function (root) {
      orig(root);
      const anchor = root.querySelector('.cards a[href="#epargne"]');
      if (anchor && !root.querySelector('a[href="#scanneur"]')) {
        anchor.parentElement.insertAdjacentHTML('beforeend', '<a class="card-link" href="#scanneur"><span class="tag">🔍</span><h3>Scanneur de frais</h3><p>Ce que les frais de vos placements vous coûtent sur 10 à 30 ans, et ce qu’il vous reste après impôts.</p></a>');
      }
    };
  });
  HZ.render();
})();
