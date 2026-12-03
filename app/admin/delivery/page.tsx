import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-guard";
import { DistrictToggle } from "./district-toggle";

export const dynamic = "force-dynamic";

export default async function AdminDelivery() {
  await requireAdmin();
  const rows = await prisma.deliveryRate.findMany({ orderBy: { district: "asc" }, select: { district: true, active: true } });
  return (
    <>
      <h1>Delivery</h1>
      <p className="adm-sub">Delivery is free all over Sri Lanka. The only choice here is whether we deliver to a district at all. A district that is switched off cannot be chosen at checkout.</p>
      <div className="adm-tablewrap">
        <table className="adm-table" style={{ minWidth: 0 }}>
          <caption>{rows.filter((r) => r.active).length} of {rows.length} districts active</caption>
          <thead><tr><th scope="col">District</th><th scope="col">Delivery fee</th><th scope="col">Status</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.district}><td>{r.district}</td><td>Free</td><td><DistrictToggle district={r.district} initial={r.active} /></td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
