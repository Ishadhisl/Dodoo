import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin-guard";
import { colomboDateTime } from "../format";
import { ResolveButton } from "./resolve-button";

export const dynamic = "force-dynamic";

export default async function AdminMessages() {
  await requireStaff();
  const messages = await prisma.contactMessage.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <>
      <h1>Messages</h1>
      <p className="adm-sub">Messages from the Contact form that nobody has answered yet. Reply by email, then press “Mark as done”.</p>
      {messages.length === 0 ? <p>No new messages.</p> : messages.map((m) => (
        <article className="adm-listing" key={m.id} data-message={m.id}>
          <h3 style={{ margin: "0 0 4px" }}>{m.topic}</h3>
          <p className="adm-small">{m.name} (<a href={`mailto:${m.email}`}>{m.email}</a>) · {colomboDateTime(m.createdAt)}</p>
          <p style={{ whiteSpace: "pre-wrap" }}>{m.message}</p>
          <ResolveButton id={m.id} />
        </article>
      ))}
    </>
  );
}
