import { getDb } from "@/lib/db";
import { listAllTickets } from "@/lib/support";
import { SupportDesk } from "./SupportDesk";

export const dynamic = "force-dynamic";

// Destek: işletmelerin panelden açtığı talepler.
export default async function SupportPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const tickets = await listAllTickets(getDb());
  const { t } = await searchParams;
  return (
    <>
      <div className="adm-head"><div><h1>Destek</h1><p>İşletmelerin panellerindeki Destek sayfasından açtığı talepler. Yanıtınız firmanın panelinde görünür.</p></div></div>
      <SupportDesk tickets={tickets} initial={t ?? null} />
    </>
  );
}
