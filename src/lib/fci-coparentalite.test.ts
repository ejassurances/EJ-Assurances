import { describe, expect, it } from "vitest";
import {
  calculerFciCoparentalite,
  capitalTemporaireA,
  droits757B,
  droitsSuccessionNonParent,
  normaliserSaisie,
  prelevement990I,
  textesFci,
} from "./fci-coparentalite";

describe("barèmes fiscaux", () => {
  it("droits de succession entre non-parents : 60 % après 1 594 €", () => {
    expect(droitsSuccessionNonParent(0)).toBe(0);
    expect(droitsSuccessionNonParent(1_000)).toBe(0);
    expect(droitsSuccessionNonParent(101_594)).toBe(60_000);
  });

  it("990 I : 152 500 € d'abattement, 20 % puis 31,25 %", () => {
    expect(prelevement990I(152_500)).toBe(0);
    expect(prelevement990I(252_500)).toBe(20_000);
    // 700 000 € à 20 % + 100 000 € à 31,25 %
    expect(prelevement990I(952_500)).toBe(140_000 + 31_250);
  });

  it("757 B : 60 % au-delà de 30 500 € de primes", () => {
    expect(droits757B(30_500)).toBe(0);
    expect(droits757B(40_500)).toBe(6_000);
  });
});

describe("temporaire décès", () => {
  it("capital constant ou dégressif, nul après le terme", () => {
    const s = normaliserSaisie({
      age_parent_social: 40,
      capital_temporaire: 100_000,
      capital_temporaire_fin: 50_000,
      duree_temporaire_ans: 10,
    });
    expect(capitalTemporaireA(s, 40)).toBe(100_000);
    expect(capitalTemporaireA(s, 45)).toBe(75_000);
    expect(capitalTemporaireA(s, 50)).toBe(0);
  });

  it("le capital de fin ne peut dépasser le capital de départ", () => {
    const s = normaliserSaisie({ capital_temporaire: 50_000, capital_temporaire_fin: 80_000 });
    expect(s.capital_temporaire_fin).toBe(50_000);
  });
});

describe("FCI complète", () => {
  const exemple = {
    age_parent_social: 35,
    age_enfant: 0,
    patrimoine_transmis: 200_000,
    budget_mensuel: 70,
    rendement_pct: 3,
    temporaire_active: true,
    cotisation_temporaire_mensuelle: 20,
    capital_temporaire: 100_000,
    capital_temporaire_fin: 100_000,
    duree_temporaire_ans: 18,
  };

  it("sans solution : droits de succession à 60 %", () => {
    const r = calculerFciCoparentalite(exemple);
    expect(r.sans_solution.droits_succession).toBe(droitsSuccessionNonParent(200_000));
    expect(r.sans_solution.net_recu).toBeCloseTo(200_000 - r.sans_solution.droits_succession, 2);
  });

  it("en cas de vie, la temporaire coûte quelques milliers d'euros à 65 ans", () => {
    const r = calculerFciCoparentalite(exemple);
    const ecart = r.en_cas_de_vie.ecart ?? 0;
    expect(ecart).toBeGreaterThan(5_000);
    expect(ecart).toBeLessThan(12_000);
    expect(r.en_cas_de_vie.cotisations_temporaire_totales).toBe(20 * 12 * 18);
  });

  it("en cas de décès précoce, l'enfant reçoit beaucoup plus avec la temporaire", () => {
    const r = calculerFciCoparentalite(exemple);
    const premier = r.scenarios[0]!;
    expect(premier.assurance_vie_seule.age_parent).toBe(36);
    expect(premier.avec_temporaire!.capital_net).toBeGreaterThan(
      premier.assurance_vie_seule.capital_net + 90_000,
    );
    // 990 I : la temporaire n'entre que pour sa dernière prime annuelle, sous l'abattement.
    expect(premier.avec_temporaire!.fiscalite_assurance).toBe(0);
  });

  it("sans temporaire, une seule colonne", () => {
    const r = calculerFciCoparentalite({ ...exemple, temporaire_active: false });
    expect(r.en_cas_de_vie.avec_temporaire).toBeNull();
    expect(r.scenarios.every((sc) => sc.avec_temporaire === null)).toBe(true);
  });

  it("alerte quand les versements dépassent 70 ans et taxe la part 757 B", () => {
    const r = calculerFciCoparentalite({
      ...exemple,
      age_parent_social: 65,
      temporaire_active: false,
      budget_mensuel: 1_000,
      age_fin_versements: 80,
    });
    expect(r.alertes.some((a) => a.includes("757 B"))).toBe(true);
    const a80 = r.scenarios.find(
      (sc) => sc.assurance_vie_seule.age_parent === 80,
    )!.assurance_vie_seule;
    // 10 ans × 12 000 € = 120 000 € de primes après 70 ans → (120 000 − 30 500) × 60 %
    expect(a80.fiscalite_assurance).toBeCloseTo(53_700, 0);
  });

  it("vie entière à titre d'information", () => {
    const r = calculerFciCoparentalite({
      ...exemple,
      vie_entiere_active: true,
      capital_vie_entiere: 100_000,
      cotisation_vie_entiere_mensuelle: 200,
      age_fin_cotisations_vie_entiere: 69,
    });
    expect(r.vie_entiere?.total_cotisations).toBe(200 * 12 * 34);
    expect(r.vie_entiere?.alerte_757B).toBe(false);
  });

  it("textes pré-rédigés pour le devoir de conseil", () => {
    const t = textesFci(calculerFciCoparentalite({ ...exemple, prenom_enfant: "Lou" }));
    expect(t.exigences_client).toContain("Lou");
    expect(t.recommandation).toContain("Garance");
    expect(t.motifs).toContain("Compromis chiffré");
    expect(t.mises_en_garde.length).toBeGreaterThan(50);
  });
});
