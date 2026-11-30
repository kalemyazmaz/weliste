import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { currentUser, membershipRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/http";
import { scopeFor } from "@/lib/scope";
import { can } from "@/lib/permissions";
import { getContract } from "@/lib/contracts";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sözleşme", robots: { index: false } };

const DATE = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });

// Yazdırılabilir sözleşme: A4 düzeni, imza alanları. Yalnızca müşteriyi görebilen üyeler açar.
export default async function ContractPrint({ params }: { params: Promise<{ tenantId: string; id: string }> }) {
  const { tenantId, id } = await params;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await currentUser(db, token) : null;
  if (!user) redirect(`/giris?next=${encodeURIComponent(`/panel/${tenantId}/sozlesme/${id}`)}`);
  const role = await membershipRole(db, user.id, tenantId);
  if (!role || !can(role, "manage_customers")) notFound();
  const c = await getContract(db, tenantId, id, await scopeFor(db, tenantId, user.id, role));
  if (!c) notFound();

  return (
    <div className="ct-print">
      <div className="ct-print__bar">
        <span>{c.status === "taslak" ? "Taslak" : c.status === "imzalandi" ? "İmzalandı" : "İptal"} · son düzenleme {DATE.format(new Date(c.updatedAt))}</span>
        <PrintButton />
      </div>
      <article className="ct-paper">
        <header className="ct-paper__head">
          <strong>{c.tenantName}</strong>
          <span>{DATE.format(new Date(c.createdAt))}</span>
        </header>
        <h1>{c.title}</h1>
        <div className="ct-paper__body">{c.body}</div>
        <footer className="ct-sign">
          <div><span>Hizmet veren</span><strong>{c.tenantName}</strong><i>İmza / Kaşe</i></div>
          <div><span>Hizmet alan</span><strong>{c.customerName || " "}</strong><i>İmza</i></div>
        </footer>
      </article>
    </div>
  );
}
