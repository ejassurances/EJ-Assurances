/**
 * Fiche de Conseil et d'Information (FCI) — coparentalité.
 *
 * Protection de l'enfant social par le parent social : aucun lien de filiation
 * légal ne les unit, la transmission par succession est donc taxée à 60 %
 * (art. 777 CGI, tableau III, après l'abattement résiduel de 1 594 € de
 * l'art. 788 IV). L'assurance vie, hors succession, permet de payer ces droits
 * ou de transmettre un capital quand le parent social n'a pas de patrimoine.
 *
 * Module PUR (aucun accès réseau ni base) : le conseiller ne saisit que les
 * données du client et les montants ; tous les chiffres de la fiche (droits de
 * succession sans solution, capital projeté, comparaison avec et sans
 * temporaire décès, vie entière pour information) sont calculés ici, à
 * l'écran comme dans le PDF signé, à partir de la même saisie.
 *
 * Barèmes en vigueur au 1er janvier 2026 ; ils peuvent évoluer.
 */

/* ------------------------------------------------------------------ */
/* Barèmes fiscaux                                                     */
/* ------------------------------------------------------------------ */

export const BAREME_FISCAL = {
  /** Droits de succession entre personnes non parentes (art. 777 CGI, tableau III). */
  tauxSuccessionNonParent: 0.6,
  /** Abattement résiduel à défaut d'autre abattement (art. 788 IV CGI). */
  abattementSuccessionResiduel: 1_594,
  /** Art. 990 I : abattement par bénéficiaire, tous contrats confondus sur un même assuré. */
  abattement990I: 152_500,
  /** Art. 990 I : 20 % jusqu'à 700 000 € taxables, 31,25 % au-delà. */
  taux990ITranche1: 0.2,
  seuil990ITranche1: 700_000,
  taux990ITranche2: 0.3125,
  /** Art. 757 B : abattement global sur les primes versées après 70 ans. */
  abattement757B: 30_500,
  /** Âge charnière entre 990 I et 757 B. */
  ageCharniere: 70,
} as const;

/* ------------------------------------------------------------------ */
/* Saisie                                                              */
/* ------------------------------------------------------------------ */

/** Seules données saisies par le conseiller (stockées dans recueil_besoins.fci_coparentalite). */
export type FciCoparentaliteSaisie = {
  prenom_parent_social?: string | null;
  prenom_enfant?: string | null;
  /** Âge actuel du parent social (assuré). */
  age_parent_social: number;
  /** Âge actuel de l'enfant social (bénéficiaire). */
  age_enfant: number;
  /** Patrimoine que le parent social souhaite transmettre à l'enfant social par succession (testament). */
  patrimoine_transmis: number;
  /** Versement initial sur l'assurance vie. */
  versement_initial: number;
  /** Budget mensuel total consacré à la protection de l'enfant (assurance vie + temporaire éventuelle). */
  budget_mensuel: number;
  /** Rendement annuel net de frais retenu pour l'assurance vie, en %. */
  rendement_pct: number;
  /** Âge auquel les versements mensuels s'arrêtent (par défaut 70 ans). */
  age_fin_versements: number;
  /** Âge auquel on compare les deux options en cas de vie (par défaut 65 ans). */
  age_comparaison: number;
  assureur_vie?: string | null;
  produit_vie?: string | null;

  /** Temporaire décès optionnelle. */
  temporaire_active: boolean;
  cotisation_temporaire_mensuelle: number;
  /** Capital garanti au départ. */
  capital_temporaire: number;
  /** Capital garanti en fin de contrat (égal au capital de départ si constant ; plus bas si dégressif). */
  capital_temporaire_fin: number;
  duree_temporaire_ans: number;
  assureur_temporaire?: string | null;

  /** Vie entière : présentée à titre d'information uniquement. */
  vie_entiere_active: boolean;
  capital_vie_entiere: number;
  cotisation_vie_entiere_mensuelle: number;
  /** Âge de fin de paiement des cotisations vie entière (à fixer avant 70 ans). */
  age_fin_cotisations_vie_entiere: number;
};

const num = (v: unknown, defaut: number) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".").replace(/\s/g, "")) : Number(v);
  return Number.isFinite(n) ? n : defaut;
};
const pos = (v: unknown, defaut = 0) => Math.max(0, num(v, defaut));
const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
const bool = (v: unknown) => v === true || v === "true";

/** Valeurs par défaut d'une nouvelle fiche (exemple chiffré : 70 € / mois). */
export function saisieParDefaut(): FciCoparentaliteSaisie {
  return {
    prenom_parent_social: null,
    prenom_enfant: null,
    age_parent_social: 35,
    age_enfant: 0,
    patrimoine_transmis: 0,
    versement_initial: 0,
    budget_mensuel: 70,
    rendement_pct: 3,
    age_fin_versements: 70,
    age_comparaison: 65,
    assureur_vie: "Garance",
    produit_vie: "Garance Épargne",
    temporaire_active: true,
    cotisation_temporaire_mensuelle: 20,
    capital_temporaire: 100_000,
    capital_temporaire_fin: 100_000,
    duree_temporaire_ans: 18,
    assureur_temporaire: null,
    vie_entiere_active: false,
    capital_vie_entiere: 100_000,
    cotisation_vie_entiere_mensuelle: 0,
    age_fin_cotisations_vie_entiere: 69,
  };
}

/** Normalise une saisie brute (formulaire ou JSON en base) : bornes et valeurs par défaut. */
export function normaliserSaisie(brut: unknown): FciCoparentaliteSaisie {
  const d = saisieParDefaut();
  const r = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const ageParent = Math.min(99, Math.round(pos(r.age_parent_social, d.age_parent_social)));
  const capital = pos(r.capital_temporaire, d.capital_temporaire);
  return {
    prenom_parent_social: txt(r.prenom_parent_social),
    prenom_enfant: txt(r.prenom_enfant),
    age_parent_social: ageParent,
    age_enfant: Math.min(99, Math.round(pos(r.age_enfant, d.age_enfant))),
    patrimoine_transmis: pos(r.patrimoine_transmis),
    versement_initial: pos(r.versement_initial),
    budget_mensuel: pos(r.budget_mensuel, d.budget_mensuel),
    rendement_pct: Math.min(15, Math.max(-5, num(r.rendement_pct, d.rendement_pct))),
    age_fin_versements: Math.min(
      99,
      Math.max(ageParent, Math.round(pos(r.age_fin_versements, d.age_fin_versements))),
    ),
    age_comparaison: Math.min(
      99,
      Math.max(ageParent, Math.round(pos(r.age_comparaison, d.age_comparaison))),
    ),
    assureur_vie: txt(r.assureur_vie) ?? d.assureur_vie,
    produit_vie: txt(r.produit_vie) ?? d.produit_vie,
    temporaire_active:
      r.temporaire_active === undefined ? d.temporaire_active : bool(r.temporaire_active),
    cotisation_temporaire_mensuelle: pos(
      r.cotisation_temporaire_mensuelle,
      d.cotisation_temporaire_mensuelle,
    ),
    capital_temporaire: capital,
    capital_temporaire_fin: Math.min(capital, pos(r.capital_temporaire_fin, capital)),
    duree_temporaire_ans: Math.min(
      40,
      Math.round(pos(r.duree_temporaire_ans, d.duree_temporaire_ans)),
    ),
    assureur_temporaire: txt(r.assureur_temporaire),
    vie_entiere_active: bool(r.vie_entiere_active),
    capital_vie_entiere: pos(r.capital_vie_entiere, d.capital_vie_entiere),
    cotisation_vie_entiere_mensuelle: pos(r.cotisation_vie_entiere_mensuelle),
    age_fin_cotisations_vie_entiere: Math.min(
      99,
      Math.max(
        ageParent,
        Math.round(pos(r.age_fin_cotisations_vie_entiere, d.age_fin_cotisations_vie_entiere)),
      ),
    ),
  };
}

/* ------------------------------------------------------------------ */
/* Fiscalité                                                           */
/* ------------------------------------------------------------------ */

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Droits de succession dus par l'enfant social sur le patrimoine transmis (sans solution). */
export function droitsSuccessionNonParent(patrimoine: number): number {
  const base = Math.max(0, patrimoine - BAREME_FISCAL.abattementSuccessionResiduel);
  return r2(base * BAREME_FISCAL.tauxSuccessionNonParent);
}

/** Prélèvement de l'art. 990 I sur la base d'un bénéficiaire (après abattement de 152 500 €). */
export function prelevement990I(base: number): number {
  const taxable = Math.max(0, base - BAREME_FISCAL.abattement990I);
  const t1 = Math.min(taxable, BAREME_FISCAL.seuil990ITranche1) * BAREME_FISCAL.taux990ITranche1;
  const t2 =
    Math.max(0, taxable - BAREME_FISCAL.seuil990ITranche1) * BAREME_FISCAL.taux990ITranche2;
  return r2(t1 + t2);
}

/** Droits de l'art. 757 B pour l'enfant social : 60 % des primes versées après 70 ans au-delà de 30 500 €. */
export function droits757B(primesApres70: number): number {
  const base = Math.max(0, primesApres70 - BAREME_FISCAL.abattement757B);
  return r2(base * BAREME_FISCAL.tauxSuccessionNonParent);
}

/* ------------------------------------------------------------------ */
/* Projection de l'assurance vie                                       */
/* ------------------------------------------------------------------ */

export type EtatAssuranceVie = {
  /** Valeur totale du contrat. */
  valeur: number;
  /** Primes versées avant 70 ans (et la valeur correspondante, gains compris : 990 I). */
  primes_avant_70: number;
  valeur_avant_70: number;
  /** Primes versées à partir de 70 ans (757 B : seules les primes sont taxées, les gains sont exonérés). */
  primes_apres_70: number;
  valeur_apres_70: number;
};

/**
 * Projette l'assurance vie mois par mois jusqu'à l'âge donné du parent social.
 * `mensuelAuMois(m)` donne le versement du mois m (0 = premier mois).
 */
function projeterAssuranceVie(
  s: FciCoparentaliteSaisie,
  ageCible: number,
  mensuelAuMois: (m: number) => number,
): EtatAssuranceVie {
  const tauxMensuel = Math.pow(1 + s.rendement_pct / 100, 1 / 12) - 1;
  const nbMois = Math.max(0, Math.round((ageCible - s.age_parent_social) * 12));
  const moisFinVersements = Math.round((s.age_fin_versements - s.age_parent_social) * 12);
  const moisCharniere = Math.round((BAREME_FISCAL.ageCharniere - s.age_parent_social) * 12);

  const avant70 = s.age_parent_social < BAREME_FISCAL.ageCharniere;
  let vAvant = avant70 ? s.versement_initial : 0;
  let pAvant = vAvant;
  let vApres = avant70 ? 0 : s.versement_initial;
  let pApres = vApres;

  for (let m = 0; m < nbMois; m++) {
    vAvant *= 1 + tauxMensuel;
    vApres *= 1 + tauxMensuel;
    if (m < moisFinVersements) {
      const v = mensuelAuMois(m);
      if (m < moisCharniere) {
        vAvant += v;
        pAvant += v;
      } else {
        vApres += v;
        pApres += v;
      }
    }
  }
  return {
    valeur: r2(vAvant + vApres),
    primes_avant_70: r2(pAvant),
    valeur_avant_70: r2(vAvant),
    primes_apres_70: r2(pApres),
    valeur_apres_70: r2(vApres),
  };
}

/** Versement mensuel à l'assurance vie dans l'option « tout sur l'assurance vie ». */
const mensuelSansTemporaire = (s: FciCoparentaliteSaisie) => () => s.budget_mensuel;

/** Versement mensuel à l'assurance vie dans l'option « assurance vie + temporaire » (pendant la durée de la temporaire). */
const mensuelAvecTemporaire = (s: FciCoparentaliteSaisie) => (m: number) =>
  m < s.duree_temporaire_ans * 12
    ? Math.max(0, s.budget_mensuel - s.cotisation_temporaire_mensuelle)
    : s.budget_mensuel;

/** Capital garanti par la temporaire en cas de décès à l'âge donné (linéaire entre départ et fin), 0 hors durée. */
export function capitalTemporaireA(s: FciCoparentaliteSaisie, ageDeces: number): number {
  const ecoule = ageDeces - s.age_parent_social;
  if (
    !s.temporaire_active ||
    s.duree_temporaire_ans <= 0 ||
    ecoule < 0 ||
    ecoule >= s.duree_temporaire_ans
  )
    return 0;
  const part = ecoule / s.duree_temporaire_ans;
  return r2(s.capital_temporaire + (s.capital_temporaire_fin - s.capital_temporaire) * part);
}

/* ------------------------------------------------------------------ */
/* Scénarios de décès                                                  */
/* ------------------------------------------------------------------ */

export type ScenarioDeces = {
  age_parent: number;
  age_enfant: number;
  option: "assurance_vie_seule" | "avec_temporaire";
  capital_assurance_vie: number;
  capital_temporaire: number;
  /** Fiscalité assurance (990 I + 757 B) supportée par l'enfant social. */
  fiscalite_assurance: number;
  /** Capital d'assurance reçu net de fiscalité. */
  capital_net: number;
  /** Droits de succession sur le patrimoine (inchangés par l'assurance, payés grâce à elle). */
  droits_succession: number;
  /** Part des droits de succession couverte par le capital net (en %, plafonnée à 100). */
  couverture_droits_pct: number | null;
  /** Total net reçu par l'enfant : patrimoine − droits + capital net. */
  total_net_enfant: number;
};

function scenario(
  s: FciCoparentaliteSaisie,
  ageDeces: number,
  option: ScenarioDeces["option"],
): ScenarioDeces {
  const av = projeterAssuranceVie(
    s,
    ageDeces,
    option === "avec_temporaire" ? mensuelAvecTemporaire(s) : mensuelSansTemporaire(s),
  );
  const capTemp = option === "avec_temporaire" ? capitalTemporaireA(s, ageDeces) : 0;
  // Temporaire décès non rachetable : seule la dernière prime annuelle entre
  // dans l'assiette du 990 I (cotisations versées avant 70 ans).
  const baseTemporaire =
    capTemp > 0 && ageDeces < BAREME_FISCAL.ageCharniere
      ? s.cotisation_temporaire_mensuelle * 12
      : 0;
  // L'abattement de 152 500 € est commun à tous les contrats sur la tête du parent social.
  const fiscalite = r2(
    prelevement990I(av.valeur_avant_70 + baseTemporaire) + droits757B(av.primes_apres_70),
  );
  const capitalBrut = av.valeur + capTemp;
  const capitalNet = r2(Math.max(0, capitalBrut - fiscalite));
  const droits = droitsSuccessionNonParent(s.patrimoine_transmis);
  return {
    age_parent: ageDeces,
    age_enfant: s.age_enfant + (ageDeces - s.age_parent_social),
    option,
    capital_assurance_vie: av.valeur,
    capital_temporaire: capTemp,
    fiscalite_assurance: fiscalite,
    capital_net: capitalNet,
    droits_succession: droits,
    couverture_droits_pct:
      droits > 0 ? Math.min(100, Math.round((capitalNet / droits) * 100)) : null,
    total_net_enfant: r2(s.patrimoine_transmis - droits + capitalNet),
  };
}

/** Âges de décès présentés dans la fiche : court terme, fin de temporaire, 65, 70, 80 ans. */
export function agesScenarios(s: FciCoparentaliteSaisie): number[] {
  const a = s.age_parent_social;
  const candidats = [a + 1, a + 5, a + 10, 65, 70, 80];
  if (s.temporaire_active && s.duree_temporaire_ans > 0) {
    candidats.push(a + s.duree_temporaire_ans - 1);
  }
  return [...new Set(candidats)].filter((x) => x > a && x <= 99).sort((x, y) => x - y);
}

/* ------------------------------------------------------------------ */
/* Résultat complet de la fiche                                        */
/* ------------------------------------------------------------------ */

export type FciCoparentaliteResultat = {
  saisie: FciCoparentaliteSaisie;
  bareme: typeof BAREME_FISCAL;
  sans_solution: {
    patrimoine: number;
    droits_succession: number;
    net_recu: number;
    taux_effectif_pct: number | null;
  };
  /** Capital en cas de vie à l'âge de comparaison, avec et sans temporaire. */
  en_cas_de_vie: {
    age: number;
    assurance_vie_seule: EtatAssuranceVie;
    avec_temporaire: EtatAssuranceVie | null;
    /** Coût de la temporaire en cas de vie : capital en moins sur l'assurance vie. */
    ecart: number | null;
    cotisations_temporaire_totales: number | null;
  };
  /** Scénarios de décès : les deux options côte à côte (la seconde seulement si temporaire active). */
  scenarios: { assurance_vie_seule: ScenarioDeces; avec_temporaire: ScenarioDeces | null }[];
  vie_entiere: {
    capital: number;
    cotisation_mensuelle: number;
    age_fin_cotisations: number;
    total_cotisations: number;
    capital_sur_cotisations: number | null;
    alerte_757B: boolean;
  } | null;
  alertes: string[];
};

export function calculerFciCoparentalite(brut: unknown): FciCoparentaliteResultat {
  const s = normaliserSaisie(brut);
  const droits = droitsSuccessionNonParent(s.patrimoine_transmis);
  const temporaire = s.temporaire_active && s.duree_temporaire_ans > 0;

  const ageVie = s.age_comparaison;
  const vieSeule = projeterAssuranceVie(s, ageVie, mensuelSansTemporaire(s));
  const vieTemp = temporaire ? projeterAssuranceVie(s, ageVie, mensuelAvecTemporaire(s)) : null;
  const moisTemporaire = Math.min(
    s.duree_temporaire_ans * 12,
    Math.max(0, Math.round((Math.min(ageVie, s.age_fin_versements) - s.age_parent_social) * 12)),
  );

  const scenarios = agesScenarios(s).map((age) => ({
    assurance_vie_seule: scenario(s, age, "assurance_vie_seule"),
    avec_temporaire: temporaire ? scenario(s, age, "avec_temporaire") : null,
  }));

  const dureeVE = Math.max(0, s.age_fin_cotisations_vie_entiere - s.age_parent_social);
  const totalVE = r2(s.cotisation_vie_entiere_mensuelle * 12 * dureeVE);

  const alertes: string[] = [];
  if (s.age_fin_versements > BAREME_FISCAL.ageCharniere) {
    alertes.push(
      "Des versements sont prévus après 70 ans : ils relèvent de l'article 757 B (abattement global de 30 500 €, puis 60 % pour l'enfant social). Il est recommandé d'arrêter les versements avant 70 ans.",
    );
  }
  if (temporaire && s.cotisation_temporaire_mensuelle > s.budget_mensuel) {
    alertes.push(
      "La cotisation de la temporaire dépasse le budget mensuel : aucun versement ne reste sur l'assurance vie pendant la temporaire.",
    );
  }
  if (temporaire && s.age_parent_social + s.duree_temporaire_ans > BAREME_FISCAL.ageCharniere) {
    alertes.push(
      "La temporaire décès se poursuit au-delà de 70 ans : son tarif et sa fiscalité doivent être vérifiés avec l'assureur.",
    );
  }
  if (s.vie_entiere_active && s.age_fin_cotisations_vie_entiere > BAREME_FISCAL.ageCharniere) {
    alertes.push(
      "Les cotisations vie entière se poursuivent après 70 ans : la part correspondante relève du 757 B (60 % au-delà de 30 500 €). Prévoir des cotisations limitées s'arrêtant avant 70 ans.",
    );
  }
  if (s.rendement_pct > 5) {
    alertes.push(
      "Le rendement retenu est supérieur à 5 % par an : hypothèse optimiste, à justifier auprès du client.",
    );
  }

  return {
    saisie: s,
    bareme: BAREME_FISCAL,
    sans_solution: {
      patrimoine: s.patrimoine_transmis,
      droits_succession: droits,
      net_recu: r2(s.patrimoine_transmis - droits),
      taux_effectif_pct:
        s.patrimoine_transmis > 0 ? Math.round((droits / s.patrimoine_transmis) * 1000) / 10 : null,
    },
    en_cas_de_vie: {
      age: ageVie,
      assurance_vie_seule: vieSeule,
      avec_temporaire: vieTemp,
      ecart: vieTemp ? r2(vieSeule.valeur - vieTemp.valeur) : null,
      cotisations_temporaire_totales: temporaire
        ? r2(moisTemporaire * s.cotisation_temporaire_mensuelle)
        : null,
    },
    scenarios,
    vie_entiere: s.vie_entiere_active
      ? {
          capital: s.capital_vie_entiere,
          cotisation_mensuelle: s.cotisation_vie_entiere_mensuelle,
          age_fin_cotisations: s.age_fin_cotisations_vie_entiere,
          total_cotisations: totalVE,
          capital_sur_cotisations:
            totalVE > 0 ? Math.round((s.capital_vie_entiere / totalVE) * 100) / 100 : null,
          alerte_757B: s.age_fin_cotisations_vie_entiere > BAREME_FISCAL.ageCharniere,
        }
      : null,
    alertes,
  };
}

/** Le dossier relève-t-il de la coparentalité (formulaire familles modernes ou FCI saisie) ? */
export function estDossierCoparentalite(
  recueil: Record<string, unknown> | null | undefined,
): boolean {
  if (!recueil) return false;
  return Boolean(recueil.fci_coparentalite || recueil.profil_familles_modernes);
}

/* ------------------------------------------------------------------ */
/* Textes de la fiche (devoir de conseil)                              */
/* ------------------------------------------------------------------ */

export const fmtEuro = (v: number | null | undefined) =>
  typeof v === "number" && Number.isFinite(v)
    ? new Intl.NumberFormat("fr-FR", {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 0,
      }).format(v)
    : "—";

/** Mentions légales et d'information propres à la FCI coparentalité (ajoutées au modèle épargne). */
export const MENTIONS_COPARENTALITE: string[] = [
  "Fiche de conseil et d'information établie par le courtier en application des articles L. 521-4 et L. 522-5 du Code des assurances : le conseil porte sur l'adéquation des solutions présentées aux exigences et besoins exprimés par le client, et le cas échéant sur leur adéquation à son profil d'investisseur (test d'adéquation des produits d'investissement fondés sur l'assurance).",
  "Le parent social et l'enfant social n'ont aucun lien de filiation légal : en l'état du droit, la transmission par succession est taxée à 60 % (article 777 du CGI, tableau III) après un abattement de 1 594 € (article 788 IV du CGI). Une adoption simple ou plénière modifierait cette situation.",
  "Les capitaux d'assurance vie versés au bénéficiaire désigné ne font pas partie de la succession (article L. 132-12 du Code des assurances), sous réserve des primes manifestement exagérées au regard des facultés du souscripteur (article L. 132-13).",
  "Fiscalité au décès : primes versées avant 70 ans, article 990 I du CGI (abattement de 152 500 € par bénéficiaire, tous contrats confondus, puis 20 % jusqu'à 700 000 € et 31,25 % au-delà) ; primes versées après 70 ans, article 757 B du CGI (abattement global de 30 500 €, puis droits de succession à 60 % pour l'enfant social, les gains étant exonérés). Pour une temporaire décès, seule la fraction rattachable à la dernière prime versée est soumise au 990 I.",
  "La clause bénéficiaire doit désigner nommément l'enfant social (nom, prénoms, date et lieu de naissance). Le cabinet recommande de la faire relire et de la mettre à jour à chaque évolution familiale. L'acceptation du bénéficiaire, si elle intervient, limite les droits du souscripteur (rachat, modification de la clause).",
  "Les projections chiffrées sont des simulations indicatives fondées sur les données déclarées et sur un rendement annuel net constant retenu par hypothèse. Elles ne constituent ni un engagement de l'assureur ni une garantie de résultat. Le fonds en euros garantit le capital net de frais de gestion ; les unités de compte présentent un risque de perte en capital.",
  "La temporaire décès ne verse un capital qu'en cas de décès pendant la durée du contrat : en cas de vie à son terme, les cotisations versées restent acquises à l'assureur. Son acceptation est subordonnée à la sélection médicale de l'assureur.",
  "La vie entière est présentée à titre d'information uniquement : son coût augmente avec l'âge de souscription et elle n'est pas recommandée en première intention. Le cas échéant, des cotisations limitées s'arrêtant avant 70 ans sont à privilégier.",
  "La nature et le mode de rémunération du cabinet au titre des contrats proposés figurent dans le document d'entrée en relation (DER) remis au client (article L. 521-2 du Code des assurances).",
  "Les règles fiscales citées sont celles en vigueur à la date de la fiche et peuvent évoluer. Elles ne remplacent pas le conseil d'un notaire, notamment pour la rédaction du testament.",
];

export type TextesFci = {
  exigences_client: string;
  recommandation: string;
  motifs: string;
  mises_en_garde: string;
};

/** Textes pré-rédigés de la fiche, injectés dans le devoir de conseil (modifiables avant envoi). */
export function textesFci(res: FciCoparentaliteResultat): TextesFci {
  const s = res.saisie;
  const enfant = s.prenom_enfant ? `${s.prenom_enfant} (enfant social)` : "l'enfant social";
  const contratVie =
    [s.assureur_vie, s.produit_vie].filter(Boolean).join(" — ") ||
    "le contrat d'assurance vie proposé";
  const temporaire = s.temporaire_active && s.duree_temporaire_ans > 0;
  const mensuelAvTemp = Math.max(0, s.budget_mensuel - s.cotisation_temporaire_mensuelle);
  const v = res.en_cas_de_vie;
  const premier = res.scenarios[0];

  const exigences = [
    `Protéger ${enfant}, avec lequel le parent social n'a aucun lien de filiation légal, en lui transmettant un capital hors succession.`,
    s.patrimoine_transmis > 0
      ? `Permettre à l'enfant social de payer les droits de succession sur le patrimoine qui lui est destiné (${fmtEuro(s.patrimoine_transmis)}), estimés à ${fmtEuro(res.sans_solution.droits_succession)} au taux de 60 %.`
      : "Le parent social ne dispose pas de patrimoine significatif à transmettre : il souhaite constituer un capital pour l'enfant social.",
    `Budget mensuel maîtrisé : ${fmtEuro(s.budget_mensuel)} par mois${s.versement_initial > 0 ? `, avec un versement initial de ${fmtEuro(s.versement_initial)}` : ""}.`,
    `Situation au jour de la fiche : parent social âgé de ${s.age_parent_social} ans, enfant social âgé de ${s.age_enfant} ans.`,
  ].join("\n");

  const recommandation = [
    `Nous vous recommandons d'ouvrir ${contratVie} au bénéfice de ${enfant}, désigné nommément dans la clause bénéficiaire, avec un versement mensuel de ${fmtEuro(temporaire ? mensuelAvTemp : s.budget_mensuel)}${temporaire ? ` pendant ${s.duree_temporaire_ans} ans, puis de ${fmtEuro(s.budget_mensuel)}` : ""} jusqu'à ${s.age_fin_versements} ans.`,
    temporaire
      ? `En complément, nous vous recommandons une temporaire décès${s.assureur_temporaire ? ` (${s.assureur_temporaire})` : ""} de ${fmtEuro(s.capital_temporaire)}${s.capital_temporaire_fin < s.capital_temporaire ? ` dégressive jusqu'à ${fmtEuro(s.capital_temporaire_fin)}` : ""} pendant ${s.duree_temporaire_ans} ans, pour une cotisation de ${fmtEuro(s.cotisation_temporaire_mensuelle)} par mois, afin de protéger l'enfant tant que l'épargne constituée est encore faible.`
      : "Aucune temporaire décès n'est retenue : l'intégralité du budget est affectée à l'assurance vie.",
    `Capital projeté à ${v.age} ans : ${fmtEuro((v.avec_temporaire ?? v.assurance_vie_seule).valeur)} (rendement net retenu de ${s.rendement_pct.toLocaleString("fr-FR")} % par an).`,
  ].join("\n");

  const motifs = [
    `Sans solution, ${enfant} paierait ${fmtEuro(res.sans_solution.droits_succession)} de droits de succession sur ${fmtEuro(s.patrimoine_transmis)} transmis (taux de 60 % entre personnes non parentes).`,
    "Le capital d'assurance vie est transmis hors succession et bénéficie, pour les primes versées avant 70 ans, de l'abattement de 152 500 € de l'article 990 I : c'est l'outil le plus efficace pour transmettre à un enfant sans lien légal, avec un budget que vous pouvez ajuster à tout moment.",
    temporaire && premier?.avec_temporaire
      ? `Compromis chiffré de la temporaire : en cas de décès à ${premier.assurance_vie_seule.age_parent} ans, l'enfant recevrait ${fmtEuro(premier.avec_temporaire.capital_net)} net avec la temporaire contre ${fmtEuro(premier.assurance_vie_seule.capital_net)} avec l'assurance vie seule. En cas de vie, la temporaire a un coût : à ${v.age} ans, le capital de l'assurance vie serait de ${fmtEuro(v.avec_temporaire?.valeur)} contre ${fmtEuro(v.assurance_vie_seule.valeur)} sans temporaire, soit un écart de ${fmtEuro(v.ecart)}.`
      : null,
    "La vie entière n'est pas retenue en première intention en raison de son coût, qui augmente fortement avec l'âge.",
    "Les versements sont prévus jusqu'à 70 ans au plus afin que l'ensemble des primes relève de l'article 990 I et non de l'article 757 B (60 % pour l'enfant social au-delà de 30 500 €).",
  ]
    .filter(Boolean)
    .join("\n");

  const misesEnGarde = [
    "Les montants projetés sont des simulations indicatives, non garanties, fondées sur un rendement constant. Le rendement réel du fonds en euros et des unités de compte peut être inférieur ; les unités de compte comportent un risque de perte en capital.",
    temporaire
      ? "La temporaire décès ne verse rien en cas de vie au terme du contrat : les cotisations restent acquises à l'assureur. Elle est soumise à l'acceptation médicale de l'assureur."
      : null,
    "La clause bénéficiaire doit désigner nommément l'enfant social et être mise à jour à chaque changement de situation. Les primes manifestement exagérées au regard de vos revenus et de votre patrimoine pourraient être réintégrées dans la succession.",
    "Les droits de succession sur le patrimoine restent dus : l'assurance vie permet de les payer, elle ne les supprime pas. Consultez un notaire pour la rédaction du testament en faveur de l'enfant social.",
    ...res.alertes,
  ]
    .filter(Boolean)
    .join("\n");

  return { exigences_client: exigences, recommandation, motifs, mises_en_garde: misesEnGarde };
}
