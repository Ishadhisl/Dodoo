import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-guard";
import { CareManager, type AdminCenter } from "./care-manager";

export const dynamic = "force-dynamic";

export default async function AdminCareCenters() {
  await requireAdmin();
  const rows = await prisma.provider.findMany({ orderBy: { name: "asc" }, take: 300, include: { closures: { orderBy: { startDate: "desc" }, take: 20 } } });
  const centers: AdminCenter[] = rows.map((p) => ({
    id: p.id, name: p.name, type: p.type, address: p.address, city: p.city, phone: p.phone ?? "", website: p.website ?? "",
    services: p.services as string[], latitude: p.latitude == null ? null : Number(p.latitude), longitude: p.longitude == null ? null : Number(p.longitude),
    hours: (p.openingHours ?? {}) as Record<string, string>, closedOnPoya: p.closedOnPoya, closedOnPublicHolidays: p.closedOnPublicHolidays, isActive: p.isActive,
    closures: p.closures.map((c) => ({ id: c.id, startDate: c.startDate.toISOString().slice(0, 10), endDate: c.endDate?.toISOString().slice(0, 10) ?? null, reason: c.reason, customHours: c.customHours }))
  }));
  return (
    <>
      <h1>Care centers</h1>
      <p className="adm-sub">Add or edit a care center, its weekly opening hours (Sri Lanka time), whether it closes on Poya or public holidays, and one-off closures. Holiday dates are kept under <a href="/admin/holidays">Holidays</a>.</p>
      <CareManager centers={centers} />
    </>
  );
}
