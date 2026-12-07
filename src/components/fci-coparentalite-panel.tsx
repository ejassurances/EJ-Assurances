import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  calculerFciCoparentalite,
  estDossierCoparentalite,
  fmtEuro,
  normaliserSaisie,
  textesFci,
  type FciCoparentaliteSaisie,
  type TextesFci,
} from "@/lib/fci-coparentalite";

type Props = {
  dossierId: string;
  recueil: Record<string, unknown> | null;
  /** Insère les textes de la fiche dans le devoir de conseil (zones modifiables). */
  onAppliquer: (textes: TextesFci, saisie: FciCoparentaliteSaisie) => void;
};

/** Saisie initiale : fiche enregistrée, sinon valeurs par défaut + prénom de l'enfant du formulaire public. */
function saisieInitiale(recueil: Record<string, unknown> | null): FciCoparentaliteSaisie {
  const existante = recueil?.fci_coparentalite;
  if (existante) return normaliserSaisie(existante);
  const profil = (recueil?.profil_familles_modernes ?? null) as Record<string, unknown> | null;
  return normaliserSaisie({ prenom_enfant: profil?.prenom_enfant ?? null });
}

/**
 * FCI coparentalité : le conseiller ne saisit que les données du client et
 * les montants ; droits de succession, capital projeté et comparaison avec /
 * sans temporaire décès sont calculés automatiquement. La saisie est
 * enregistrée dans le recueil du dossier et reprise dans le PDF signé.
 */
export function FciCoparentalitePanel({ dossierId, recueil, onAppliquer }: Props) {
  const [ouvert, setOuvert] = useState(estDossierCoparentalite(recueil));
  const [saisie, setSaisie] = useState<FciCoparentaliteSaisie>(() => saisieInitiale(recueil));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Le recueil arrive après le premier rendu : on reprend la fiche enregistrée.
  const recueilCle = recueil
    ? JSON.stringify(recueil.fci_coparentalite ?? recueil.profil_familles_modernes ?? null)
    : "";
  useEffect(() => {
    if (!recueil) return;
    setSaisie(saisieInitiale(recueil));
    if (estDossierCoparentalite(recueil)) setOuvert(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recueilCle]);

  const res = useMemo(() => calculerFciCoparentalite(saisie), [saisie]);
  const temporaire = saisie.temporaire_active && saisie.duree_temporaire_ans > 0;

  const maj = <K extends keyof FciCoparentaliteSaisie>(k: K, v: FciCoparentaliteSaisie[K]) =>
    setSaisie((s) => {
      const suivant = { ...s, [k]: v };
      // Capital constant par défaut : le capital de fin suit le capital de départ.
      if (k === "capital_temporaire" && s.capital_temporaire_fin === s.capital_temporaire) {
        suivant.capital_temporaire_fin = v as number;
      }
      return suivant;
    });

  const enregistrer = async (inserer: boolean) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const propre = normaliserSaisie(saisie);
      // Relecture du recueil juste avant l'écriture pour ne rien écraser d'autre.
      const { data, error: errLecture } = await supabase
        .from("dossiers")
        .select("recueil_besoins")
        .eq("id", dossierId)
        .single();
      if (errLecture) throw new Error(errLecture.message);
      const actuel = ((data as { recueil_besoins: Record<string, unknown> | null } | null)
        ?.recueil_besoins ?? {}) as Record<string, unknown>;
      const { error: errMaj } = await supabase
        .from("dossiers")
        .update({ recueil_besoins: { ...actuel, fci_coparentalite: propre } as never })
        .eq("id", dossierId);
      if (errMaj) throw new Error(errMaj.message);
      setSaisie(propre);
      if (inserer) {
        onAppliquer(textesFci(calculerFciCoparentalite(propre)), propre);
        setMsg(
          "Fiche enregistrée et insérée dans le devoir de conseil ci-dessous : relisez avant validation.",
        );
      } else {
        setMsg("Fiche enregistrée.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible");
    } finally {
      setBusy(false);
    }
  };

  if (!ouvert) {
    return (
      <div className="rounded-2xl border border-dashed border-line p-4 text-sm text-ink-muted">
        Famille en coparentalité ?{" "}
        <button type="button" onClick={() => setOuvert(true)} className="underline hover:text-ink">
          Ouvrir la FCI coparentalité (parent social → enfant social)
        </button>
      </div>
    );
  }

  const v = res.en_cas_de_vie;

  return (
    <section
      className="rounded-2xl border border-line bg-surface p-5"
      aria-label="FCI coparentalité"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-medium text-ink">
            Fiche de conseil et d'information — coparentalité
          </h3>
          <p className="text-sm text-ink-muted">
            Saisissez les données du client et les montants : tous les calculs sont automatiques et
            repris dans le PDF du devoir de conseil.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOuvert(false)}
          className="text-xs text-ink-muted underline"
        >
          Replier
        </button>
      </div>

      {/* ---------------- Saisie ---------------- */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Bloc titre="Client">
          <Texte
            label="Prénom du parent social"
            value={saisie.prenom_parent_social}
            onChange={(x) => maj("prenom_parent_social", x)}
          />
          <Texte
            label="Prénom de l'enfant social"
            value={saisie.prenom_enfant}
            onChange={(x) => maj("prenom_enfant", x)}
          />
          <Nombre
            label="Âge du parent social"
            suffixe="ans"
            value={saisie.age_parent_social}
            onChange={(x) => maj("age_parent_social", x)}
          />
          <Nombre
            label="Âge de l'enfant social"
            suffixe="ans"
            value={saisie.age_enfant}
            onChange={(x) => maj("age_enfant", x)}
          />
          <Nombre
            label="Patrimoine transmis à l'enfant (succession)"
            suffixe="€"
            value={saisie.patrimoine_transmis}
            onChange={(x) => maj("patrimoine_transmis", x)}
          />
        </Bloc>

        <Bloc titre="Assurance vie">
          <Texte
            label="Assureur"
            value={saisie.assureur_vie}
            onChange={(x) => maj("assureur_vie", x)}
          />
          <Texte
            label="Contrat"
            value={saisie.produit_vie}
            onChange={(x) => maj("produit_vie", x)}
          />
          <Nombre
            label="Budget mensuel total"
            suffixe="€ / mois"
            value={saisie.budget_mensuel}
            onChange={(x) => maj("budget_mensuel", x)}
          />
          <Nombre
            label="Versement initial"
            suffixe="€"
            value={saisie.versement_initial}
            onChange={(x) => maj("versement_initial", x)}
          />
          <Nombre
            label="Rendement net annuel"
            suffixe="%"
            pas={0.1}
            value={saisie.rendement_pct}
            onChange={(x) => maj("rendement_pct", x)}
          />
          <Nombre
            label="Fin des versements"
            suffixe="ans"
            value={saisie.age_fin_versements}
            onChange={(x) => maj("age_fin_versements", x)}
          />
          <Nombre
            label="Âge de comparaison (en cas de vie)"
            suffixe="ans"
            value={saisie.age_comparaison}
            onChange={(x) => maj("age_comparaison", x)}
          />
        </Bloc>

        <div className="space-y-4">
          <Bloc
            titre="Temporaire décès (option)"
            bascule={{
              actif: saisie.temporaire_active,
              onChange: (x) => maj("temporaire_active", x),
            }}
          >
            {saisie.temporaire_active && (
              <>
                <Texte
                  label="Assureur"
                  value={saisie.assureur_temporaire}
                  onChange={(x) => maj("assureur_temporaire", x)}
                />
                <Nombre
                  label="Cotisation (incluse dans le budget)"
                  suffixe="€ / mois"
                  value={saisie.cotisation_temporaire_mensuelle}
                  onChange={(x) => maj("cotisation_temporaire_mensuelle", x)}
                />
                <Nombre
                  label="Capital au départ"
                  suffixe="€"
                  value={saisie.capital_temporaire}
                  onChange={(x) => maj("capital_temporaire", x)}
                />
                <Nombre
                  label="Capital en fin de contrat"
                  suffixe="€"
                  value={saisie.capital_temporaire_fin}
                  onChange={(x) => maj("capital_temporaire_fin", x)}
                />
                <Nombre
                  label="Durée"
                  suffixe="ans"
                  value={saisie.duree_temporaire_ans}
                  onChange={(x) => maj("duree_temporaire_ans", x)}
                />
                <button
                  type="button"
                  onClick={() => maj("duree_temporaire_ans", Math.max(1, 18 - saisie.age_enfant))}
                  className="text-xs text-ink-muted underline"
                >
                  Jusqu'aux 18 ans de l'enfant ({Math.max(1, 18 - saisie.age_enfant)} ans)
                </button>
              </>
            )}
          </Bloc>
          <Bloc
            titre="Vie entière (information)"
            bascule={{
              actif: saisie.vie_entiere_active,
              onChange: (x) => maj("vie_entiere_active", x),
            }}
          >
            {saisie.vie_entiere_active && (
              <>
                <Nombre
                  label="Capital"
                  suffixe="€"
                  value={saisie.capital_vie_entiere}
                  onChange={(x) => maj("capital_vie_entiere", x)}
                />
                <Nombre
                  label="Cotisation estimée"
                  suffixe="€ / mois"
                  value={saisie.cotisation_vie_entiere_mensuelle}
                  onChange={(x) => maj("cotisation_vie_entiere_mensuelle", x)}
                />
                <Nombre
                  label="Fin des cotisations (avant 70 ans)"
                  suffixe="ans"
                  value={saisie.age_fin_cotisations_vie_entiere}
                  onChange={(x) => maj("age_fin_cotisations_vie_entiere", x)}
                />
              </>
            )}
          </Bloc>
        </div>
      </div>

      {/* ---------------- Résultats ---------------- */}
      <div className="mt-6 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Chiffre
            label="Sans solution : droits de succession (60 %)"
            valeur={fmtEuro(res.sans_solution.droits_succession)}
            detail={`sur ${fmtEuro(res.sans_solution.patrimoine)} transmis — l'enfant reçoit ${fmtEuro(res.sans_solution.net_recu)}`}
            alerte={res.sans_solution.droits_succession > 0}
          />
          <Chiffre
            label={`Assurance vie seule à ${v.age} ans`}
            valeur={fmtEuro(v.assurance_vie_seule.valeur)}
            detail={`${fmtEuro(saisie.budget_mensuel)} / mois sur l'assurance vie`}
          />
          {v.avec_temporaire && (
            <Chiffre
              label={`Avec temporaire à ${v.age} ans`}
              valeur={fmtEuro(v.avec_temporaire.valeur)}
              detail={`Coût de la temporaire en cas de vie : ${fmtEuro(v.ecart)} (cotisations : ${fmtEuro(v.cotisations_temporaire_totales)})`}
            />
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="mb-2 text-left text-sm font-medium text-ink">
              Capital net reçu par l'enfant social en cas de décès du parent social
            </caption>
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-muted">
                <th className="py-2 pr-3">Décès à</th>
                <th className="py-2 pr-3">Âge de l'enfant</th>
                <th className="py-2 pr-3">Assurance vie seule (net)</th>
                {temporaire && <th className="py-2 pr-3">Assurance vie + temporaire (net)</th>}
                {res.sans_solution.droits_succession > 0 && (
                  <th className="py-2 pr-3">Droits couverts</th>
                )}
              </tr>
            </thead>
            <tbody>
              {res.scenarios.map(({ assurance_vie_seule: a, avec_temporaire: t }) => {
                const meilleur = t ?? a;
                return (
                  <tr key={a.age_parent} className="border-b border-line/60">
                    <td className="py-2 pr-3">{a.age_parent} ans</td>
                    <td className="py-2 pr-3">{a.age_enfant} ans</td>
                    <td className="py-2 pr-3">
                      {fmtEuro(a.capital_net)}
                      {a.fiscalite_assurance > 0 && (
                        <span className="block text-xs text-ink-muted">
                          fiscalité : {fmtEuro(a.fiscalite_assurance)}
                        </span>
                      )}
                    </td>
                    {temporaire && t && (
                      <td className="py-2 pr-3">
                        <span
                          className={
                            t.capital_net > a.capital_net ? "font-medium text-emerald-700" : ""
                          }
                        >
                          {fmtEuro(t.capital_net)}
                        </span>
                        {t.capital_temporaire > 0 && (
                          <span className="block text-xs text-ink-muted">
                            dont temporaire : {fmtEuro(t.capital_temporaire)}
                          </span>
                        )}
                      </td>
                    )}
                    {res.sans_solution.droits_succession > 0 && (
                      <td className="py-2 pr-3">
                        {a.couverture_droits_pct ?? 0} %
                        {temporaire && t ? ` / ${meilleur.couverture_droits_pct ?? 0} %` : ""}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {res.vie_entiere && (
          <p className="rounded-lg bg-surface-elevated p-3 text-sm text-ink">
            <strong>Vie entière, à titre d'information :</strong> capital de{" "}
            {fmtEuro(res.vie_entiere.capital)} pour {fmtEuro(res.vie_entiere.cotisation_mensuelle)}{" "}
            par mois jusqu'à {res.vie_entiere.age_fin_cotisations} ans, soit{" "}
            {fmtEuro(res.vie_entiere.total_cotisations)} de cotisations au total. Solution coûteuse,
            non recommandée en première intention.
          </p>
        )}

        {res.alertes.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {res.alertes.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => enregistrer(true)}
          className="rounded-full bg-[#0A192F] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A192F]/90 disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : "Enregistrer et insérer dans le devoir de conseil"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => enregistrer(false)}
          className="rounded-full border border-line px-4 py-2 text-sm hover:bg-surface-elevated disabled:opacity-50"
        >
          Enregistrer la fiche
        </button>
        {msg && <span className="text-sm text-emerald-700">{msg}</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
    </section>
  );
}

function Bloc({
  titre,
  children,
  bascule,
}: {
  titre: string;
  children: React.ReactNode;
  bascule?: { actif: boolean; onChange: (v: boolean) => void };
}) {
  return (
    <fieldset className="space-y-2 rounded-xl border border-line p-3">
      <legend className="flex items-center gap-2 px-1 text-sm font-medium text-ink">
        {bascule && (
          <input
            type="checkbox"
            checked={bascule.actif}
            onChange={(e) => bascule.onChange(e.target.checked)}
          />
        )}
        {titre}
      </legend>
      {children}
    </fieldset>
  );
}

function Nombre({
  label,
  value,
  onChange,
  suffixe,
  pas = 1,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  suffixe?: string;
  pas?: number;
}) {
  return (
    <label className="block text-xs text-ink-muted">
      {label}
      <span className="mt-1 flex items-center gap-2">
        <input
          type="number"
          inputMode="decimal"
          step={pas}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
          className="w-full rounded-md border border-line bg-background px-2 py-1.5 text-sm text-ink"
        />
        {suffixe && <span className="shrink-0">{suffixe}</span>}
      </span>
    </label>
  );
}

function Texte({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-xs text-ink-muted">
      {label}
      <input
        type="text"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-line bg-background px-2 py-1.5 text-sm text-ink"
      />
    </label>
  );
}

function Chiffre({
  label,
  valeur,
  detail,
  alerte = false,
}: {
  label: string;
  valeur: string;
  detail?: string;
  alerte?: boolean;
}) {
  return (
    <div className={`rounded-lg p-3 ${alerte ? "bg-red-50" : "bg-surface-elevated"}`}>
      <p className="text-xs text-ink-muted">{label}</p>
      <p className={`text-lg font-semibold ${alerte ? "text-red-700" : "text-ink"}`}>{valeur}</p>
      {detail && <p className="text-xs text-ink-muted">{detail}</p>}
    </div>
  );
}
