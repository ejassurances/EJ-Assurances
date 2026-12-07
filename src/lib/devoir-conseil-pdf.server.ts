import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { labelForBranche } from "@/lib/recueil-besoins-schemas";
import {
  OPTIONS_DECISION,
  STATUT_OFFRE_LABEL,
  type OffreComparee,
  type StatutOffre,
} from "@/lib/devoir-conseil-modeles";
import { COUVERTURE_LABEL, type LigneGarantie } from "@/lib/garanties-grille";
import {
  PDF_FOOTER_HEIGHT,
  dessinerEntete,
  dessinerPiedsDePage,
  referenceDocument,
} from "@/lib/pdf-entete-pied";
import { regrouperEcheancierParAnnee, type LigneVueEcheancier } from "@/lib/echeancier-comparatif";

/**
 * Génération native du PDF du devoir de conseil (pdf-lib, JS pur — compatible
 * runtime serverless). Mise en page soignée : bandeau d'en-tête, sections
 * numérotées, tableau comparatif des offres, encadrés de mise en garde,
 * options de décision et bloc de preuve de signature électronique.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface DevoirPdfInput {
  contenu: any;
  type_assurance: string;
  statut: string;
  recommandation: string | null;
  motifs: string | null;
  mises_en_garde: string | null;
  signature_png: string | null;
  signed_at: string | null;
  signed_ip: string | null;
  hash: string | null;
  refus_motif: string | null;
  refuse_le: string | null;
}

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 52;
const CONTENT = A4[0] - MARGIN * 2;

const INK = rgb(0.04, 0.1, 0.18);
const WHITE = rgb(1, 1, 1);
const MUTED = rgb(0.42, 0.46, 0.52);
const GOLD = rgb(0.78, 0.63, 0.19);
const LINE = rgb(0.85, 0.87, 0.9);
const SOFT = rgb(0.96, 0.97, 0.98);
const WARN_BG = rgb(0.996, 0.965, 0.89);
const WARN_BORDER = rgb(0.85, 0.68, 0.25);
const OK = rgb(0.09, 0.44, 0.29);
const BAD = rgb(0.6, 0.14, 0.14);

/** Polices standard = WinAnsi : on neutralise les caractères non encodables. */
function safe(text: string) {
  return String(text ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u20AC/g, "EUR")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x20-\x7E\u00A1-\u00FF]/g, "");
}

const euro = (v?: number | null) =>
  typeof v === "number" && Number.isFinite(v)
    ? `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(v)} EUR`
    : "-";

/** Montant avec centimes (cotisations mensuelles). */
const euro2 = (v?: number | null) =>
  typeof v === "number" && Number.isFinite(v)
    ? `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} EUR`
    : "-";

const dateFr = (v?: string | null) => (v ? new Date(v).toLocaleDateString("fr-FR") : "-");
const dateHeureFr = (v?: string | null) => (v ? new Date(v).toLocaleString("fr-FR") : "-");

export async function genererPdfDevoirConseil(input: DevoirPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const c = input.contenu ?? {};
  const cab = c.cabinet ?? {};
  const cli = c.client ?? {};
  const dos = c.dossier ?? {};
  const conseil = c.conseil ?? {};

  const pages: PDFPage[] = [];
  let page = doc.addPage(A4);
  pages.push(page);
  let y = A4[1] - MARGIN;
  let section = 0;

  const newPage = () => {
    page = doc.addPage(A4);
    pages.push(page);
    y = dessinerEntete(page, { font, bold, margin: MARGIN });
  };
  const ensure = (needed: number) => {
    if (y - needed < PDF_FOOTER_HEIGHT + 8) newPage();
  };

  const wrap = (text: string, f: PDFFont, size: number, maxWidth: number) => {
    const lines: string[] = [];
    // Découpage par ligne AVANT safe() : safe() supprime les retours à la ligne.
    for (const paragraph of String(text ?? "")
      .split("\n")
      .map(safe)) {
      let line = "";
      for (const w of paragraph.split(/\s+/)) {
        const candidate = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(candidate, size) > maxWidth && line) {
          lines.push(line);
          line = w;
        } else {
          line = candidate;
        }
      }
      lines.push(line);
    }
    return lines;
  };

  const para = (
    text: string,
    opts: {
      size?: number;
      bold?: boolean;
      italic?: boolean;
      color?: typeof INK;
      gap?: number;
      x?: number;
      width?: number;
    } = {},
  ) => {
    const size = opts.size ?? 9.5;
    const f = opts.bold ? bold : opts.italic ? italic : font;
    const x = opts.x ?? MARGIN;
    const width = opts.width ?? CONTENT;
    for (const l of wrap(text, f, size, width)) {
      ensure(size + 4.5);
      page.drawText(l, { x, y: y - size, size, font: f, color: opts.color ?? INK });
      y -= size + 4.5;
    }
    y -= opts.gap ?? 0;
  };

  const titreSection = (titre: string) => {
    section += 1;
    ensure(40);
    y -= 8;
    page.drawText(`${section}.`, { x: MARGIN, y: y - 11, size: 11, font: bold, color: GOLD });
    page.drawText(safe(titre.toUpperCase()), {
      x: MARGIN + 20,
      y: y - 11,
      size: 10.5,
      font: bold,
      color: INK,
    });
    y -= 17;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: A4[0] - MARGIN, y },
      thickness: 0.8,
      color: GOLD,
    });
    y -= 11;
  };

  const kv = (label: string, value: string, opts: { color?: typeof INK } = {}) => {
    ensure(15);
    page.drawText(safe(label), { x: MARGIN, y: y - 9.5, size: 8.5, font, color: MUTED });
    const lines = wrap(value, bold, 9.5, CONTENT - 160);
    lines.forEach((l, i) => {
      if (i > 0) {
        y -= 13;
        ensure(15);
      }
      page.drawText(l, {
        x: MARGIN + 160,
        y: y - 9.5,
        size: 9.5,
        font: bold,
        color: opts.color ?? INK,
      });
    });
    y -= 15;
  };

  const encadre = (titre: string, texte: string) => {
    const size = 9;
    const inner = CONTENT - 24;
    const lines = wrap(texte, font, size, inner);
    const h = 30 + lines.length * (size + 4);
    ensure(h + 6);
    page.drawRectangle({
      x: MARGIN,
      y: y - h,
      width: CONTENT,
      height: h,
      color: WARN_BG,
      borderColor: WARN_BORDER,
      borderWidth: 0.8,
    });
    page.drawText(safe(titre.toUpperCase()), {
      x: MARGIN + 12,
      y: y - 17,
      size: 8.5,
      font: bold,
      color: rgb(0.45, 0.32, 0.03),
    });
    let ly = y - 30;
    for (const l of lines) {
      page.drawText(l, { x: MARGIN + 12, y: ly, size, font, color: rgb(0.28, 0.2, 0.02) });
      ly -= size + 4;
    }
    y -= h + 10;
  };

  /** Tableau comparatif des offres. */
  const tableauOffres = (offres: OffreComparee[]) => {
    const cols = [
      { key: "compagnie", label: "Compagnie / produit", w: 0.34 },
      { key: "cotisation", label: "Cotisation /mois", w: 0.16 },
      { key: "cout", label: "Cout total", w: 0.16 },
      { key: "statut", label: "Appreciation", w: 0.34 },
    ];
    const widths = cols.map((col) => col.w * CONTENT);
    const headH = 20;
    ensure(headH + 30);

    page.drawRectangle({ x: MARGIN, y: y - headH, width: CONTENT, height: headH, color: INK });
    let x = MARGIN + 8;
    cols.forEach((col, i) => {
      page.drawText(safe(col.label), { x, y: y - 13.5, size: 8, font: bold, color: WHITE });
      x += widths[i]!;
    });
    y -= headH;

    offres.forEach((o, idx) => {
      const nom =
        [o.compagnie, o.produit].filter(Boolean).join(" - ") +
          (o.formule ? ` (formule ${o.formule})` : "") || "-";
      const appreciation = STATUT_OFFRE_LABEL[o.statut as StatutOffre] ?? o.statut;
      const cell1 = wrap(nom, font, 8.5, widths[0]! - 12);
      const cell4 = wrap(
        appreciation + (o.commentaire ? ` : ${o.commentaire}` : ""),
        font,
        8.5,
        widths[3]! - 12,
      );
      const rowH = Math.max(22, 12 + Math.max(cell1.length, cell4.length) * 11);
      ensure(rowH);
      if (idx % 2 === 1) {
        page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT, height: rowH, color: SOFT });
      }
      page.drawLine({
        start: { x: MARGIN, y: y - rowH },
        end: { x: A4[0] - MARGIN, y: y - rowH },
        thickness: 0.5,
        color: LINE,
      });

      const retenue = o.statut === "retenue";
      cell1.forEach((l, i) => {
        page.drawText(l, {
          x: MARGIN + 8,
          y: y - 14 - i * 11,
          size: 8.5,
          font: retenue ? bold : font,
          color: INK,
        });
      });
      page.drawText(safe(euro(o.cotisation_mensuelle)), {
        x: MARGIN + widths[0]! + 8,
        y: y - 14,
        size: 8.5,
        font,
        color: INK,
      });
      page.drawText(safe(euro(o.cout_total)), {
        x: MARGIN + widths[0]! + widths[1]! + 8,
        y: y - 14,
        size: 8.5,
        font,
        color: INK,
      });
      cell4.forEach((l, i) => {
        page.drawText(l, {
          x: MARGIN + widths[0]! + widths[1]! + widths[2]! + 8,
          y: y - 14 - i * 11,
          size: 8.5,
          font: retenue ? bold : font,
          color: retenue ? OK : o.statut === "ecartee" ? BAD : INK,
        });
      });
      y -= rowH;
    });
    y -= 10;
  };

  /** Tableau des garanties du produit retenu, poste par poste (grille validee). */
  const tableauGaranties = (lignes: LigneGarantie[]) => {
    const cols = [
      { label: "Poste de garantie", w: 0.34 },
      { label: "Couverture", w: 0.18 },
      { label: "Maximum de prise en charge", w: 0.28 },
      { label: "Delai de carence", w: 0.2 },
    ];
    const widths = cols.map((col) => col.w * CONTENT);
    const headH = 20;
    ensure(headH + 30);

    page.drawRectangle({ x: MARGIN, y: y - headH, width: CONTENT, height: headH, color: INK });
    let hx = MARGIN + 8;
    cols.forEach((col, i) => {
      page.drawText(safe(col.label), { x: hx, y: y - 13.5, size: 8, font: bold, color: WHITE });
      hx += widths[i]!;
    });
    y -= headH;

    lignes.forEach((l, idx) => {
      const c1 = wrap(l.libelle, font, 8.5, widths[0]! - 12);
      const c3 = wrap(l.plafond ?? "-", font, 8.5, widths[2]! - 12);
      const c4 = wrap(l.delai_carence ?? "-", font, 8.5, widths[3]! - 12);
      const rowH = Math.max(20, 12 + Math.max(c1.length, c3.length, c4.length) * 11);
      ensure(rowH);
      if (idx % 2 === 1) {
        page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT, height: rowH, color: SOFT });
      }
      page.drawLine({
        start: { x: MARGIN, y: y - rowH },
        end: { x: A4[0] - MARGIN, y: y - rowH },
        thickness: 0.5,
        color: LINE,
      });
      c1.forEach((t, i) =>
        page.drawText(t, { x: MARGIN + 8, y: y - 14 - i * 11, size: 8.5, font, color: INK }),
      );
      page.drawText(safe(COUVERTURE_LABEL[l.couverture] ?? String(l.couverture)), {
        x: MARGIN + widths[0]! + 8,
        y: y - 14,
        size: 8.5,
        font: bold,
        color: l.couverture === "oui" ? OK : l.couverture === "non" ? BAD : INK,
      });
      c3.forEach((t, i) =>
        page.drawText(t, {
          x: MARGIN + widths[0]! + widths[1]! + 8,
          y: y - 14 - i * 11,
          size: 8.5,
          font,
          color: INK,
        }),
      );
      c4.forEach((t, i) =>
        page.drawText(t, {
          x: MARGIN + widths[0]! + widths[1]! + widths[2]! + 8,
          y: y - 14 - i * 11,
          size: 8.5,
          font,
          color: INK,
        }),
      );
      y -= rowH;
    });
    y -= 10;
  };

  /* ---------------------- En-tête commun ---------------------- */
  y = dessinerEntete(page, { font, bold, margin: MARGIN });

  para("DEVOIR DE CONSEIL", { size: 14, bold: true });
  para(`Reference du document : ${referenceDocument(dos.reference, "DC")}`, {
    size: 9,
    bold: true,
    color: GOLD,
  });
  para(safe(labelForBranche(input.type_assurance)), { size: 12, bold: true });
  para(
    `Document remis en application des articles L. 521-1 et suivants du Code des assurances (DDA) - Dossier ${dos.reference ?? "-"} - Etabli le ${dateFr(c.genere_le)}`,
    { size: 8.5, color: MUTED, gap: 6 },
  );

  /* ---------------------- Identification ---------------------- */
  titreSection("Identification des parties");
  kv("Cabinet", String(cab.nom ?? "-"));
  kv("Immatriculation", `${cab.orias ?? "-"} - SIRET ${cab.siret ?? "-"}`);
  kv("Client", String(cli.nom ?? "-"));
  if (cli.email) kv("Adresse e-mail", String(cli.email));
  if (cli.telephone) kv("Telephone", String(cli.telephone));
  kv("Reference du dossier", String(dos.reference ?? "-"));

  /* ---------------------- 2. Exigences ---------------------- */
  titreSection("Vos exigences et besoins");
  para(
    String(
      conseil.exigences_client ??
        "Exigences et besoins recueillis lors de l'entretien de decouverte.",
    ),
    { gap: 4 },
  );

  /* ------- Detail par assure (emprunteur : un pret, plusieurs tetes) ------- */
  const assures: any[] = Array.isArray(c.assures) ? c.assures : [];
  if (assures.length > 0) {
    titreSection(
      assures.length > 1
        ? "Assures du pret : exigences et couverture de chaque emprunteur"
        : "Assure du pret : exigences et couverture",
    );
    para(
      "Le present dossier porte sur un pret unique comportant " +
        `${assures.length} tete${assures.length > 1 ? "s" : ""} assuree${assures.length > 1 ? "s" : ""}. ` +
        "Chaque emprunteur dispose de sa propre quotite, de ses propres exigences et de son propre contrat d'assurance.",
      { size: 8.5, color: MUTED, gap: 6 },
    );

    for (const a of assures) {
      ensure(70);
      const titre =
        [a.nom, a.lien_libelle].filter(Boolean).join(" - ") || `Assure ${a.rang ?? ""}`.trim();
      page.drawRectangle({ x: MARGIN, y: y - 18, width: CONTENT, height: 18, color: SOFT });
      page.drawText(safe(titre.toUpperCase()), {
        x: MARGIN + 8,
        y: y - 12.5,
        size: 8.5,
        font: bold,
        color: INK,
      });
      const droite = [
        a.quotite_pct != null ? `Quotite ${a.quotite_pct} %` : null,
        a.age != null ? `${a.age} ans` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      if (droite) {
        const w = font.widthOfTextAtSize(safe(droite), 8.5);
        page.drawText(safe(droite), {
          x: A4[0] - MARGIN - 8 - w,
          y: y - 12.5,
          size: 8.5,
          font,
          color: MUTED,
        });
      }
      y -= 24;

      if (a.date_naissance) kv("Date de naissance", dateFr(a.date_naissance));
      if (a.csp) kv("Categorie socio-professionnelle", String(a.csp));
      kv("Statut fumeur", a.fumeur ? "Fumeur" : "Non-fumeur");

      const exigences: string[] = Array.isArray(a.exigences) ? a.exigences : [];
      if (exigences.length > 0) {
        para("Exigences et besoins propres a cet assure :", { size: 8.5, bold: true });
        for (const e of exigences)
          para(`- ${e}`, { size: 8.5, x: MARGIN + 10, width: CONTENT - 10 });
        y -= 2;
      }

      const cv = a.couverture ?? null;
      if (cv) {
        para(
          cv.origine === "contrat"
            ? "Assurance personnelle en place pour cet assure :"
            : "Solution retenue pour cet assure :",
          { size: 8.5, bold: true },
        );
        const sol = [cv.compagnie, cv.produit].filter(Boolean).join(" - ");
        if (sol) kv("Compagnie / produit", sol, { color: OK });
        if (cv.formule) kv("Formule", String(cv.formule));
        if (cv.numero) kv("Numero de contrat", String(cv.numero));
        if (cv.quotite_pct != null) kv("Quotite assuree", `${cv.quotite_pct} %`);
        if (cv.type_cotisation)
          kv(
            "Mode de cotisation",
            cv.type_cotisation === "CRD"
              ? "CRD - cotisation degressive sur capital restant du"
              : cv.type_cotisation === "CI"
                ? "CI - cotisation constante sur capital initial"
                : String(cv.type_cotisation),
          );
        if (cv.cotisation_mensuelle != null)
          kv("Cotisation mensuelle", euro2(Number(cv.cotisation_mensuelle)));
        if (cv.cout_total != null) kv("Cout total sur la duree", euro(Number(cv.cout_total)));
        if (cv.garanties) kv("Garanties", String(cv.garanties));
      } else {
        para(
          "Aucun contrat ni devis retenu n'est encore rattache a cet assure : sa couverture reste a l'etude.",
          { size: 8.5, color: BAD },
        );
      }

      const etudiees: any[] = Array.isArray(a.couvertures_etudiees) ? a.couvertures_etudiees : [];
      const autres = etudiees.filter(
        (e) => !cv || e.compagnie !== cv.compagnie || e.produit !== cv.produit,
      );
      if (autres.length > 0) {
        para(
          `Autres offres etudiees pour cet assure : ${autres
            .map((e) =>
              [
                [e.compagnie, e.produit].filter(Boolean).join(" - "),
                e.cotisation_mensuelle != null
                  ? `${euro2(Number(e.cotisation_mensuelle))} /mois`
                  : null,
              ]
                .filter(Boolean)
                .join(" · "),
            )
            .join(" ; ")}.`,
          { size: 8.5, color: MUTED },
        );
      }
      y -= 8;
    }
  }

  /* ---------------------- 3. Offres comparées ---------------------- */
  const offres: OffreComparee[] = Array.isArray(conseil.offres) ? conseil.offres : [];
  if (offres.length > 0) {
    titreSection("Offres comparees et appreciation qualitative");
    para(
      "Les offres ci-dessous ont ete etudiees a garanties au moins equivalentes. L'appreciation est qualitative et motivee : aucune note chiffree n'est attribuee.",
      { size: 8.5, color: MUTED, gap: 6 },
    );
    tableauOffres(offres);
  }

  /* ---------------------- 4. Base de calcul (conditionnel) ---------------------- */
  const assiette = conseil.assiette as string | undefined;
  if (assiette) {
    titreSection("Base de calcul du cout de l'assurance");
    kv(
      "Assiette retenue",
      assiette === "capital_restant_du"
        ? "Capital restant du (tarification degressive)"
        : "Capital initial (tarification fixe)",
    );
    if (conseil.capital_assure != null) kv("Capital assure", euro(Number(conseil.capital_assure)));
    if (conseil.capital_restant_du != null)
      kv("Capital restant du", euro(Number(conseil.capital_restant_du)));
    if (conseil.quotite != null) kv("Quotite assuree", `${conseil.quotite} %`);
    if (conseil.duree_mois != null) kv("Duree residuelle", `${conseil.duree_mois} mois`);
    para(
      assiette === "capital_restant_du"
        ? "La cotisation est calculee chaque annee sur le capital restant du : elle diminue au fil du remboursement du pret."
        : "La cotisation est calculee sur le capital initial emprunte : elle reste constante pendant toute la duree du pret.",
      { size: 8.5, color: MUTED, gap: 4 },
    );
  }

  /* ---------------------- 5. Recommandation ---------------------- */
  titreSection("Notre recommandation");
  const solution = [conseil.compagnie, conseil.produit].filter(Boolean).join(" - ");
  if (solution) kv("Solution recommandee", solution, { color: OK });
  if (conseil.montant_total != null)
    kv("Cout total de l'assurance sur la duree du pret", euro(Number(conseil.montant_total)));
  if (conseil.type_cotisation === "CRD") {
    const min = conseil.cotisation_min != null ? Number(conseil.cotisation_min) : null;
    const max = conseil.cotisation_max != null ? Number(conseil.cotisation_max) : null;
    if (conseil.cotisation_mensuelle != null) {
      kv(
        "Cotisation mensuelle moyenne",
        euro2(Number(conseil.cotisation_mensuelle)) +
          (min != null && max != null
            ? ` (de ${euro2(min)} a ${euro2(max)} selon l'evolution du capital restant du)`
            : ""),
      );
    }
    para(
      "Mode de calcul CRD : la cotisation est recalculee sur le capital restant du. Elle est donc degressive et diminue au fil du remboursement du pret.",
      { size: 8.5, color: MUTED, gap: 4 },
    );
  } else if (conseil.cotisation_mensuelle != null) {
    kv("Cotisation mensuelle", euro2(Number(conseil.cotisation_mensuelle)));
    if (conseil.type_cotisation === "CI") {
      para(
        "Mode de calcul CI : la cotisation est calculee sur le capital initial emprunte et reste identique pendant toute la duree du pret.",
        { size: 8.5, color: MUTED, gap: 4 },
      );
    }
  }
  if (conseil.frais_dossier != null) kv("Frais de dossier", euro(Number(conseil.frais_dossier)));
  if (conseil.frais_souscription != null)
    kv("Frais de souscription", euro(Number(conseil.frais_souscription)));
  if (conseil.frais_courtage != null) kv("Frais de courtage", euro(Number(conseil.frais_courtage)));
  if (conseil.frais_adhesion != null) kv("Frais d'adhesion", euro(Number(conseil.frais_adhesion)));
  if (
    (conseil.frais_courtage != null && Number(conseil.frais_courtage) > 0) ||
    (conseil.frais_adhesion != null && Number(conseil.frais_adhesion) > 0)
  ) {
    para(
      "Le cabinet propose, dans le cadre de ce dossier, une solution permettant de reduire ou de prendre en charge tout ou partie de ses frais de courtage habituellement factures au client. Le detail de cette prise en charge est precise ci-dessus. Ces frais sont distincts de la commission percue par le cabinet aupres de la compagnie, qui reste interne et n'est jamais affichee au client.",
      { size: 8.5, color: MUTED, gap: 4 },
    );
  }
  if (input.type_assurance === "emprunteur" && conseil.economie_estimee != null)
    kv("Economie estimee", euro(Number(conseil.economie_estimee)));
  y -= 4;
  para(String(input.recommandation ?? "-"), { gap: 4 });

  /** Comparatif garantie par garantie : contrat actuel du client vs offre proposee. */
  const tableauComparatif = (
    lignes: {
      libelle: string;
      actuel_couverture: string;
      actuel_detail: string | null;
      propose_couverture: string;
      propose_detail: string | null;
    }[],
  ) => {
    const cols = [
      { label: "Poste de garantie", w: 0.34 },
      { label: "Votre contrat actuel", w: 0.33 },
      { label: "Offre proposee", w: 0.33 },
    ];
    const widths = cols.map((col) => col.w * CONTENT);
    const headH = 20;
    ensure(headH + 30);
    page.drawRectangle({ x: MARGIN, y: y - headH, width: CONTENT, height: headH, color: INK });
    let hx = MARGIN + 8;
    cols.forEach((col, i) => {
      page.drawText(safe(col.label), { x: hx, y: y - 13.5, size: 8, font: bold, color: WHITE });
      hx += widths[i]!;
    });
    y -= headH;

    const texte = (couv: string, detail: string | null) => {
      const label = COUVERTURE_LABEL[couv as keyof typeof COUVERTURE_LABEL] ?? couv;
      return detail ? `${label} — ${detail}` : label;
    };

    lignes.forEach((l, idx) => {
      const c1 = wrap(l.libelle, font, 8.5, widths[0]! - 12);
      const c2 = wrap(texte(l.actuel_couverture, l.actuel_detail), font, 8.5, widths[1]! - 12);
      const c3 = wrap(texte(l.propose_couverture, l.propose_detail), font, 8.5, widths[2]! - 12);
      const rowH = Math.max(20, 12 + Math.max(c1.length, c2.length, c3.length) * 11);
      ensure(rowH);
      if (idx % 2 === 1) {
        page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT, height: rowH, color: SOFT });
      }
      page.drawLine({
        start: { x: MARGIN, y: y - rowH },
        end: { x: A4[0] - MARGIN, y: y - rowH },
        thickness: 0.5,
        color: LINE,
      });
      c1.forEach((t, i) =>
        page.drawText(t, { x: MARGIN + 8, y: y - 14 - i * 11, size: 8.5, font, color: INK }),
      );
      c2.forEach((t, i) =>
        page.drawText(t, {
          x: MARGIN + widths[0]! + 8,
          y: y - 14 - i * 11,
          size: 8.5,
          font,
          color: l.actuel_couverture === "non" ? BAD : INK,
        }),
      );
      c3.forEach((t, i) =>
        page.drawText(t, {
          x: MARGIN + widths[0]! + widths[1]! + 8,
          y: y - 14 - i * 11,
          size: 8.5,
          font: bold,
          color: l.propose_couverture === "oui" ? OK : l.propose_couverture === "non" ? BAD : INK,
        }),
      );
      y -= rowH;
    });
    y -= 10;
  };

  /* Garanties du produit issues de la grille validee */
  const gp = c.garanties_produit ?? null;
  if (gp) {
    const detail: LigneGarantie[] = Array.isArray(gp.detail) ? gp.detail : [];
    const couvertes: string[] = Array.isArray(gp.couvertes) ? gp.couvertes : [];
    const optionnelles: string[] = Array.isArray(gp.optionnelles) ? gp.optionnelles : [];
    const nonCouvertes: string[] = Array.isArray(gp.non_couvertes) ? gp.non_couvertes : [];
    titreSection("Garanties du contrat propose");
    if (detail.length > 0) {
      tableauGaranties(detail);
    } else {
      if (couvertes.length) kv("Garanties couvertes", couvertes.join(" ; "));
      if (optionnelles.length) kv("Garanties en option", optionnelles.join(" ; "));
      if (nonCouvertes.length) kv("Garanties NON couvertes", nonCouvertes.join(" ; "));
    }
    para(
      "Ce releve est etabli d'apres les conditions generales et l'IPID du produit, verifies et valides par le cabinet.",
      { size: 8.5, color: MUTED, gap: 4 },
    );
  }

  /* FCI coparentalite : transmission du parent social vers l'enfant social.
     Chiffres recalcules cote serveur a partir de la saisie du conseiller. */
  const fci = c.fci_coparentalite ?? null;
  if (fci && fci.saisie) {
    const fs = fci.saisie;
    const temp = Boolean(fs.temporaire_active && fs.duree_temporaire_ans > 0);
    titreSection("Fiche de conseil et d'information - coparentalite");
    para(
      "Le parent social et l'enfant social n'ont aucun lien de filiation legal : sans solution, la transmission par succession est taxee a 60 %. " +
        "L'assurance vie, hors succession, permet de payer ces droits ou de constituer un capital pour l'enfant. Les montants ci-dessous sont des simulations indicatives, non garanties.",
      { size: 8.5, color: MUTED, gap: 6 },
    );
    kv(
      "Parent social",
      `${fs.prenom_parent_social ? fs.prenom_parent_social + ", " : ""}${fs.age_parent_social} ans`,
    );
    kv("Enfant social", `${fs.prenom_enfant ? fs.prenom_enfant + ", " : ""}${fs.age_enfant} ans`);
    kv("Patrimoine transmis par succession", euro(fs.patrimoine_transmis));
    kv(
      "Sans solution",
      `${euro(fci.sans_solution?.droits_succession)} de droits de succession - l'enfant recoit ${euro(fci.sans_solution?.net_recu)}`,
      { color: BAD },
    );
    kv(
      "Assurance vie",
      `${[fs.assureur_vie, fs.produit_vie].filter(Boolean).join(" - ") || "-"} : budget de ${euro(fs.budget_mensuel)} / mois` +
        (fs.versement_initial > 0 ? `, versement initial ${euro(fs.versement_initial)}` : "") +
        `, versements jusqu'a ${fs.age_fin_versements} ans, rendement net retenu ${fs.rendement_pct} % / an`,
    );
    if (temp) {
      kv(
        "Temporaire deces (option)",
        `${euro(fs.capital_temporaire)}${fs.capital_temporaire_fin < fs.capital_temporaire ? ` degressif jusqu'a ${euro(fs.capital_temporaire_fin)}` : ""} pendant ${fs.duree_temporaire_ans} ans, ${euro2(fs.cotisation_temporaire_mensuelle)} / mois (inclus dans le budget)`,
      );
    }
    const vie = fci.en_cas_de_vie ?? {};
    kv(
      `En cas de vie a ${vie.age} ans`,
      `Assurance vie seule : ${euro(vie.assurance_vie_seule?.valeur)}` +
        (vie.avec_temporaire
          ? ` - avec temporaire : ${euro(vie.avec_temporaire.valeur)} (cout de la temporaire : ${euro(vie.ecart)})`
          : ""),
    );

    const colsF = temp
      ? [
          { label: "Deces du parent a", w: 0.17 },
          { label: "Age de l'enfant", w: 0.15 },
          { label: "Assurance vie seule (net)", w: 0.23 },
          { label: "Assurance vie + temporaire (net)", w: 0.25 },
          { label: "Dont temporaire", w: 0.2 },
        ]
      : [
          { label: "Deces du parent a", w: 0.25 },
          { label: "Age de l'enfant", w: 0.25 },
          { label: "Capital net recu", w: 0.25 },
          { label: "Fiscalite assurance", w: 0.25 },
        ];
    const wF = colsF.map((col) => col.w * CONTENT);
    const enteteF = () => {
      page.drawRectangle({ x: MARGIN, y: y - 18, width: CONTENT, height: 18, color: INK });
      let hx = MARGIN + 4;
      colsF.forEach((col, i) => {
        page.drawText(safe(col.label), { x: hx, y: y - 12, size: 7, font: bold, color: WHITE });
        hx += wF[i]!;
      });
      y -= 18;
    };
    ensure(60);
    y -= 4;
    enteteF();
    const scen: any[] = Array.isArray(fci.scenarios) ? fci.scenarios : [];
    scen.forEach((sc, idx) => {
      const a = sc.assurance_vie_seule ?? {};
      const t = sc.avec_temporaire ?? null;
      const rowH = 12;
      if (y - rowH < PDF_FOOTER_HEIGHT + 20) {
        ensure(rowH + 40);
        enteteF();
      }
      if (idx % 2 === 1)
        page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT, height: rowH, color: SOFT });
      const cells = temp
        ? [
            `${a.age_parent} ans`,
            `${a.age_enfant} ans`,
            euro(a.capital_net),
            euro(t?.capital_net),
            euro(t?.capital_temporaire),
          ]
        : [
            `${a.age_parent} ans`,
            `${a.age_enfant} ans`,
            euro(a.capital_net),
            euro(a.fiscalite_assurance),
          ];
      let cx = MARGIN + 4;
      cells.forEach((txt, i) => {
        page.drawText(safe(txt), {
          x: cx,
          y: y - 8.5,
          size: 7.5,
          font: i === 3 && temp && (t?.capital_net ?? 0) > (a.capital_net ?? 0) ? bold : font,
          color: INK,
        });
        cx += wF[i]!;
      });
      y -= rowH;
    });
    y -= 6;
    para(
      "Capital net : apres prelevement de l'article 990 I (primes versees avant 70 ans, abattement de 152 500 EUR par beneficiaire) et droits de l'article 757 B (primes versees apres 70 ans). " +
        "Les droits de succession sur le patrimoine restent dus : le capital d'assurance permet de les payer.",
      { size: 8, color: MUTED, gap: 4 },
    );
    if (fci.vie_entiere) {
      const ve = fci.vie_entiere;
      encadre(
        "Vie entiere - a titre d'information uniquement",
        `Capital de ${euro(ve.capital)} pour ${euro2(ve.cotisation_mensuelle)} par mois jusqu'a ${ve.age_fin_cotisations} ans, soit ${euro(ve.total_cotisations)} de cotisations au total. ` +
          "Solution couteuse, dont le prix augmente avec l'age : non recommandee en premiere intention. Les cotisations doivent s'arreter avant 70 ans (article 757 B au-dela).",
      );
    }
    const alertesF: any[] = Array.isArray(fci.alertes) ? fci.alertes : [];
    if (alertesF.length > 0) encadre("Points d'attention", alertesF.join("\n"));
  }

  /* Echeancier comparatif emprunteur : prelevement bancaire, assurance en place,
     nouvelle assurance et economie realisee — 12 premieres echeances mois par
     mois puis une ligne par annee civile (aucune valeur deduite, meme regle
     que le tableau affiche a l'ecran). */
  const ech = c.echeancier_comparatif ?? null;
  const lignesEch: {
    rang: number;
    date: string;
    echeance: number;
    assurance_initiale: number;
    assurance_nouvelle: number;
    total_actuel: number;
    differentiel: number;
  }[] = ech && Array.isArray(ech.lignes) ? ech.lignes : [];
  if (lignesEch.length > 0) {
    titreSection("Echeancier comparatif : prelevements et economie realisee");
    para(
      "Tableau etabli a partir de votre offre de pret, a compter du mois prevu de la substitution" +
        (ech.date_effet ? ` (${String(ech.date_effet).split("-").reverse().join("/")})` : "") +
        ". Douze premieres echeances detaillees mois par mois, puis une ligne par annee civile jusqu'a la fin du pret. L'economie compare le prelevement total actuel (echeance banque + assurance banque) au prelevement avec l'assurance proposee : un montant negatif signale que la nouvelle assurance coute in fine plus cher, jamais masque.",
      { size: 8.5, color: MUTED, gap: 6 },
    );
    if (ech.type_cotisation === "CRD") {
      encadre(
        "Information importante : cotisation calculee sur le capital restant du",
        "L'assurance proposee est tarifee sur le capital restant du : la cotisation est plus elevee les premieres annees puis diminue au fil du remboursement du pret. Une cotisation moyenne plus basse qu'un contrat a capital initial n'implique donc pas une cotisation plus basse des la premiere echeance.",
      );
    }

    const colsE = [
      { label: "Date d'echeance", w: 0.19 },
      { label: "Echeance banque (hors assurance)", w: 0.18 },
      { label: "Assurance banque", w: 0.16 },
      { label: "Total", w: 0.16 },
      { label: "Assurance EJ Assurances", w: 0.16 },
      { label: "Economie realisee", w: 0.15 },
    ];
    const wE = colsE.map((col) => col.w * CONTENT);
    const enteteE = () => {
      page.drawRectangle({ x: MARGIN, y: y - 20, width: CONTENT, height: 20, color: INK });
      let hx = MARGIN + 4;
      colsE.forEach((col, i) => {
        const lignesLabel = wrap(col.label, bold, 6.6, wE[i]! - 6);
        lignesLabel.slice(0, 2).forEach((l, li) => {
          page.drawText(safe(l), { x: hx, y: y - 9 - li * 8, size: 6.6, font: bold, color: WHITE });
        });
        hx += wE[i]!;
      });
      y -= 20;
    };
    ensure(60);
    enteteE();
    const m2 = (n: number) =>
      n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const vue: LigneVueEcheancier[] = regrouperEcheancierParAnnee(lignesEch as never, 12);
    vue.forEach((v, idx) => {
      const rowH = 11;
      if (y - rowH < MARGIN + 60) {
        ensure(rowH + 40);
        enteteE();
      }
      if (idx % 2 === 1)
        page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT, height: rowH, color: SOFT });
      const dateCol =
        v.type === "mois"
          ? String(v.ligne.date).split("-").reverse().join("/")
          : `Annee ${v.annee} (${v.nb_mois} mois)`;
      const echeance = v.type === "mois" ? v.ligne.echeance : v.echeance;
      const assInit = v.type === "mois" ? v.ligne.assurance_initiale : v.assurance_initiale;
      const total = v.type === "mois" ? v.ligne.total_actuel : v.total_actuel;
      const assNouv = v.type === "mois" ? v.ligne.assurance_nouvelle : v.assurance_nouvelle;
      const diff = v.type === "mois" ? v.ligne.differentiel : v.differentiel;
      const economie = -diff;
      const cells = [
        dateCol,
        m2(echeance),
        m2(assInit),
        m2(total),
        m2(assNouv),
        (economie < 0 ? "-" : "") + m2(Math.abs(economie)),
      ];
      let cx = MARGIN + 4;
      cells.forEach((t, i) => {
        page.drawText(safe(t), {
          x: cx,
          y: y - 8,
          size: 6.4,
          font: i === 5 ? bold : v.type === "annee" ? bold : font,
          color: i === 5 ? (economie < 0 ? BAD : OK) : INK,
        });
        cx += wE[i]!;
      });
      y -= rowH;
    });
    y -= 6;
    ensure(40);
    para(
      `Total de l'assurance de la banque sur la periode : ${euro(Number(ech.total_assurance_initiale))} — ` +
        `total de l'assurance proposee : ${euro(Number(ech.total_assurance_nouvelle))}.`,
      { size: 9, gap: 6 },
    );

    /* Conditions financieres : frais ponctuels et recapitulatif economie brute/nette. */
    const fraisCourtage = Number(conseil.frais_courtage ?? 0);
    const fraisDossier = Number(conseil.frais_dossier ?? 0);
    const fraisAdhesion = Number(conseil.frais_adhesion ?? 0);
    const economieBrute = Number(ech.economie_brute ?? 0);
    const economieNette = Number(ech.economie_nette ?? economieBrute);
    ensure(90);
    titreSection("Conditions financieres");
    para(
      "Frais ponctuels du nouveau contrat, jamais etales sur la duree : deduits une seule fois de l'economie brute pour obtenir l'economie nette.",
      { size: 8.5, color: MUTED, gap: 6 },
    );
    kv("Frais de courtage", euro(fraisCourtage));
    kv("Frais de dossier", euro(fraisDossier));
    kv("Frais d'adhesion", euro(fraisAdhesion));
    y -= 4;
    kv(
      "Economie brute (cotisations seules)",
      (economieBrute < 0 ? "-" : "") + euro(Math.abs(economieBrute)),
      {
        color: economieBrute < 0 ? BAD : OK,
      },
    );
    kv(
      "Economie nette (apres frais)",
      (economieNette < 0 ? "-" : "") + euro(Math.abs(economieNette)),
      {
        color: economieNette < 0 ? BAD : OK,
      },
    );
  }

  /* Comparatif avec le contrat actuel du client — uniquement a partir des grilles
     de garanties validees dans le CRM. Aucune source externe n'est interrogee ;
     a defaut de grille validee, la mention "non disponible" est imprimee. */
  const cmp = c.comparatif_contrat_actuel ?? null;
  if (cmp) {
    titreSection("Comparatif avec votre contrat actuel");
    kv(
      "Contrat actuel",
      [
        String(cmp.compagnie_actuelle ?? "-"),
        cmp.edition_annee ? `edition ${cmp.edition_annee}` : null,
        cmp.cotisation_actuelle != null ? `${euro(Number(cmp.cotisation_actuelle))} / mois` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    );
    if (cmp.niveau_souhaite) {
      const souhaits: Record<string, string> = {
        conserver: "Conserver un niveau de garanties equivalent",
        ameliorer: "Faire evoluer la couverture",
        peu_importe: "Sans preference exprimee",
      };
      kv("Souhait exprime", souhaits[String(cmp.niveau_souhaite)] ?? String(cmp.niveau_souhaite));
    }
    if (cmp.disponible && Array.isArray(cmp.lignes) && cmp.lignes.length > 0) {
      tableauComparatif(cmp.lignes);
      para(
        "Le releve du contrat actuel provient des conditions generales que vous nous avez remises, analysees puis verifiees poste par poste par le cabinet. Aucune equivalence n'est presumee a partir d'un contrat similaire.",
        { size: 8.5, color: MUTED, gap: 4 },
      );
    } else {
      para(String(cmp.motif ?? "Non disponible pour comparaison."), {
        size: 9,
        color: BAD,
        gap: 4,
      });
      para(
        "Le cabinet ne compare que des garanties verifiees dans son propre referentiel : aucune equivalence n'est deduite d'un contrat similaire ni d'une source exterieure.",
        { size: 8.5, color: MUTED, gap: 4 },
      );
    }
  }

  /* ---------------------- 6. Motifs ---------------------- */
  titreSection("Motifs du conseil au regard de vos exigences (point 2)");
  para(String(input.motifs ?? "-"), { gap: 4 });

  /* ---------------------- 7. Mises en garde ---------------------- */
  if (input.mises_en_garde) {
    titreSection("Mises en garde");
    encadre("A retenir avant de souscrire", input.mises_en_garde);
  }

  /* ---------------------- 8. Accusé de remise ---------------------- */
  titreSection("Accuse de remise des documents d'information");
  const remis = [
    {
      label: "Document d'information sur le produit d'assurance (IPID)",
      ok: conseil.ipid_remis !== false,
    },
    { label: "Conditions generales et tableau de garanties (CG)", ok: conseil.cg_remis !== false },
    { label: "Grille tarifaire / proposition d'assurance", ok: conseil.tarifs_remis !== false },
    { label: "Document d'entree en relation (DER)", ok: conseil.der_remis !== false },
  ];
  for (const r of remis) {
    ensure(15);
    page.drawRectangle({
      x: MARGIN,
      y: y - 11,
      width: 9,
      height: 9,
      borderColor: INK,
      borderWidth: 0.8,
      color: r.ok ? INK : WHITE,
    });
    if (r.ok) {
      page.drawText("X", { x: MARGIN + 1.8, y: y - 9.5, size: 7.5, font: bold, color: WHITE });
    }
    page.drawText(safe(r.label), { x: MARGIN + 16, y: y - 10, size: 9, font, color: INK });
    y -= 15;
  }
  y -= 2;
  para(
    "Le client reconnait avoir recu, prealablement a toute souscription, les documents coches ci-dessus et avoir eu le temps necessaire pour en prendre connaissance.",
    { size: 8.5, color: MUTED, gap: 4 },
  );

  /* ---------------------- 9. Décision du client ---------------------- */
  titreSection("Decision du client");
  const refuse = input.statut === "refuse";
  const signe = input.statut === "signe";
  for (const opt of OPTIONS_DECISION) {
    const coche = (opt.code === "A" && signe) || (opt.code === "C" && refuse);
    ensure(34);
    page.drawRectangle({
      x: MARGIN,
      y: y - 11,
      width: 9,
      height: 9,
      borderColor: coche ? INK : LINE,
      borderWidth: 0.9,
      color: coche ? INK : WHITE,
    });
    if (coche)
      page.drawText("X", { x: MARGIN + 1.8, y: y - 9.5, size: 7.5, font: bold, color: WHITE });
    page.drawText(safe(opt.titre), {
      x: MARGIN + 16,
      y: y - 10,
      size: 9,
      font: bold,
      color: coche ? INK : MUTED,
    });
    y -= 15;
    para(opt.texte, { size: 8.5, color: MUTED, x: MARGIN + 16, width: CONTENT - 16, gap: 4 });
  }

  if (refuse) {
    encadre(
      "Motif de refus (mention obligatoire - option C)",
      `${input.refus_motif ?? "-"}\nRefus enregistre le ${dateHeureFr(input.refuse_le)}.`,
    );
  }

  /* ---------------------- 10. Signature ---------------------- */
  titreSection("Signature electronique du client");
  if (input.signature_png) {
    try {
      const base64 = input.signature_png.split(",").pop() ?? "";
      const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
      const png = await doc.embedPng(bytes);
      const dims = png.scale(1);
      const w = Math.min(190, dims.width);
      const h = (dims.height / dims.width) * w;
      ensure(h + 16);
      page.drawImage(png, { x: MARGIN, y: y - h, width: w, height: h });
      y -= h + 10;
    } catch {
      para("[signature illisible]", { color: MUTED });
    }
  } else {
    para(
      signe || refuse
        ? "Reponse enregistree sans trace graphique."
        : "En attente de la reponse du client.",
      { size: 9, color: MUTED, gap: 2 },
    );
  }
  kv(
    "Statut",
    signe ? "Accepte et signe" : refuse ? "Refuse (option C)" : "En attente de reponse",
    {
      color: signe ? OK : refuse ? BAD : INK,
    },
  );
  kv("Horodatage", dateHeureFr(input.signed_at ?? input.refuse_le));
  kv("Adresse IP", input.signed_ip ?? "-");
  kv("Empreinte SHA-256", (input.hash ?? "-").slice(0, 40) + (input.hash ? "..." : ""));
  y -= 2;
  para(
    "Signature electronique simple au sens du reglement eIDAS (article 25). La date, l'heure, l'adresse IP, le navigateur et l'empreinte du document sont conserves par le cabinet a titre de preuve.",
    { size: 8, color: MUTED, gap: 6 },
  );

  /* ---------------------- 11. Mentions légales ---------------------- */
  const mentions: string[] = Array.isArray(c.mentions_legales) ? c.mentions_legales : [];
  if (mentions.length > 0) {
    titreSection("Mentions legales et informations reglementaires");
    for (const m of mentions) {
      ensure(16);
      page.drawText("-", { x: MARGIN, y: y - 8, size: 8, font, color: GOLD });
      para(m, { size: 8, color: MUTED, x: MARGIN + 10, width: CONTENT - 10, gap: 1 });
    }
  }

  /* ---------------------- Pieds de page communs ---------------------- */
  dessinerPiedsDePage(doc, { font, margin: MARGIN });

  return doc.save();
}
