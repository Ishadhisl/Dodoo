import { adminListings } from "@/lib/admin-stats";
import { requireStaff } from "@/lib/admin-guard";
import { ListingCard } from "./listing-card";

export const dynamic = "force-dynamic";

export default async function AdminAdoption() {
  await requireStaff();
  const [pending, live] = await Promise.all([adminListings("PENDING_REVIEW"), adminListings("PUBLISHED")]);
  return (
    <>
      <h1>Adoption</h1>
      <p className="adm-sub">Every “Rehome a pet” listing waits here. Approve it to publish it, or reject it with a reason the owner will read.</p>
      <h2>Waiting for review ({pending.length})</h2>
      {pending.length === 0 ? <p>Nothing to review.</p> : pending.map((l) => <ListingCard key={l.id} l={l} live={false} />)}
      <h2>Live listings ({live.length})</h2>
      {live.length === 0 ? <p>No live listings.</p> : live.map((l) => <ListingCard key={l.id} l={l} live />)}
    </>
  );
}
