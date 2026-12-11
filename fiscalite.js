/* Horus — paramètres fiscaux et réglementaires (France).
 * Fichier unique tenu à jour par l'agent de veille fiscale (voir /veille-fiscale/CONSIGNES.md).
 * Ne mettre ici que des règles ADOPTÉES et en vigueur. Les projets de loi vont dans le rapport de veille.
 * Chaque valeur cite sa source. Toute modification est notée dans /veille-fiscale/journal.md.
 */
window.HORUS_FISCAL = {
  version: '2026-12-04',
  verifieLe: '2026-12-07',

  // Prélèvements sociaux — LFSS 2026 (loi n° 2025-1403 du 30/12/2025, art. 12) : CSG capital 9,2 % → 10,6 % au 01/01/2026
  PS: 0.186,          // dividendes, intérêts, plus-values mobilières (CTO), crypto, PEA (gains acquis depuis 2026), LMNP, PEL/CEL depuis 2018
  PS_PEA_AVANT_2026: 0.172, // PEA : gains acquis jusqu'au 31/12/2025, imposés au taux en vigueur avant la hausse de la LFSS 2026 (art. 12)
  PS_AV: 0.172,       // assurance vie et capitalisation, revenus fonciers, plus-values immobilières, PEL/CEL ouverts avant 2018, PEP
  PS_LIVRETS: 0,      // Livret A, LDDS, LEP, Livret Jeune

  // Prélèvement forfaitaire unique (CGI art. 200 A) : 12,8 % d'IR + PS
  IR_PFU: 0.128,      // PFU total = 31,4 % (CTO, dividendes, crypto) ; 30 % sur l'assurance vie (12,8 + 17,2)

  // Assurance vie (CGI art. 125-0 A)
  IR_AV8: 0.075,      // contrat > 8 ans, primes ≤ 150 000 €
  AV_SEUIL_PRIMES: 150000,
  ABAT_AV_SEUL: 4600,
  ABAT_AV_COUPLE: 9200,

  // PEA (CMF art. L221-30 et s.)
  PEA_PLAFOND: 150000,
  PEA_PME_PLAFOND_CUMUL: 225000,
  PEA_DUREE_EXO_IR: 5,
  PEA_COURTAGE_MAX_EN_LIGNE: 0.005,  // décret n° 2020-95
  PEA_COURTAGE_MAX_AUTRE: 0.012,
  PEA_GARDE_MAX: 0.004,

  // Crédit immobilier — décision HCSF n° D-HCSF-2021-7
  HCSF_MAX: 0.35,
  HCSF_DUREE_MAX_ANS: 25,

  sources: [
    'LFSS 2026 — loi n° 2025-1403 du 30/12/2025, art. 12 (Légifrance)',
    'LF 2026 — loi n° 2026-103 du 19/02/2026 (Légifrance)',
    'Service-Public F2329 — prélèvements sociaux sur revenus du patrimoine et de placement',
    'CGI art. 200 A (PFU), 125-0 A (assurance vie) ; CMF L221-30 (PEA)',
    'HCSF, décision D-HCSF-2021-7'
  ]
};
