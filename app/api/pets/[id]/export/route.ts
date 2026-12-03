import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
type Vaccination = { name?: string; date?: string; nextDue?: string | null };

// The built-in PDF fonts only cover Latin-1 text. Other characters (e.g. Sinhala) are replaced
// with "?" until a Unicode font (such as Noto Sans Sinhala) is embedded with @pdf-lib/fontkit.
const safe = (text: string) => text.replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");
const day = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Colombo" }) : "—");

/** Requirement 7: download a pet's health record as a PDF (owner only). */
export async function GET(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to export health records.", 401);
  const { id } = await params;
  const pet = await prisma.pet.findFirst({
    where: { id, ownerId: user.id, isArchived: false, profileKind: "OWNED" },
    select: { name: true, species: true, breed: true, sex: true, birthDate: true, weightKg: true, microchipId: true, allergies: true, medications: true, vaccinations: true, medicalNotes: true, reminders: { select: { title: true, dueAt: true, completedAt: true }, orderBy: { dueAt: "asc" } } }
  });
  if (!pet) return jsonError("Pet profile not found.", 404);

  const doc = await PDFDocument.create();
  doc.setTitle(safe(`${pet.name} - health record`));
  doc.setProducer("Dodoo");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const margin = 50, width = 595 - margin * 2;
  let page: PDFPage = doc.addPage([595, 842]);
  let y = 842 - margin;

  const ensure = (h: number) => { if (y - h < margin) { page = doc.addPage([595, 842]); y = 842 - margin; } };
  const wrap = (text: string, f: PDFFont, size: number) => {
    const lines: string[] = [];
    for (const para of safe(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > width && line) { lines.push(line); line = word; } else line = next;
      }
      lines.push(line);
    }
    return lines;
  };
  const text = (t: string, opts: { size?: number; f?: PDFFont; color?: [number, number, number] } = {}) => {
    const size = opts.size ?? 11, f = opts.f ?? font;
    for (const line of wrap(t, f, size)) { ensure(size + 6); page.drawText(line, { x: margin, y: y - size, size, font: f, color: rgb(...(opts.color ?? [0.13, 0.15, 0.13])) }); y -= size + 5; }
  };
  const heading = (t: string) => { y -= 10; text(t, { size: 14, f: bold }); page.drawLine({ start: { x: margin, y: y + 2 }, end: { x: margin + width, y: y + 2 }, thickness: 0.5, color: rgb(0.75, 0.86, 0.38) }); y -= 6; };

  text("dodoo.", { size: 22, f: bold, color: [0.15, 0.23, 0.16] });
  text(`Health record: ${pet.name}`, { size: 18, f: bold });
  text(`Exported ${day(new Date())} by ${user.name}`, { size: 9, color: [0.36, 0.38, 0.34] });

  heading("Profile");
  text(`Species: ${pet.species.replace("_", " ").toLowerCase()}    Breed: ${pet.breed || "—"}    Sex: ${pet.sex.toLowerCase()}`);
  text(`Birth date: ${day(pet.birthDate)}    Weight: ${pet.weightKg ? `${pet.weightKg} kg` : "—"}    Microchip: ${pet.microchipId || "—"}`);

  heading("Vaccinations");
  const vaccinations = (Array.isArray(pet.vaccinations) ? pet.vaccinations : []) as Vaccination[];
  if (!vaccinations.length) text("None recorded.");
  for (const v of vaccinations) text(`• ${v.name ?? "Vaccine"} — given ${v.date ?? "—"}${v.nextDue ? `, next due ${v.nextDue}` : ""}`);

  heading("Allergies");
  text(pet.allergies.length ? pet.allergies.join(", ") : "None recorded.");
  heading("Medications");
  text(pet.medications.length ? pet.medications.join(", ") : "None recorded.");

  heading("Checkups & reminders");
  if (!pet.reminders.length) text("None recorded.");
  for (const r of pet.reminders) text(`• ${day(r.dueAt)} — ${r.title}${r.completedAt ? ` (done ${day(r.completedAt)})` : ""}`);

  heading("Medical notes");
  text(pet.medicalNotes || "None recorded.");

  y -= 16;
  text("This record was entered by the pet's owner in Dodoo and has not been verified by a veterinarian.", { size: 8, color: [0.36, 0.38, 0.34] });

  const bytes = await doc.save();
  const filename = `${pet.name.replace(/[^\w-]+/g, "_") || "pet"}-health-record.pdf`;
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" }
  });
}
