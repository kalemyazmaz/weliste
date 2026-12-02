import { getDb } from "@/lib/db";
import { listAdminModules } from "@/lib/admin";
import { ModuleFlags } from "./ModuleFlags";

export const dynamic = "force-dynamic";

export default async function ModulesPage() {
  const items = await listAdminModules(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Modüller</h1><p>Kapalı bir modül tüm firmalarda gizlenir; verileri silinmez. Hangi paketlerde olduğu Paketler sayfasında belirlenir.</p></div></div>
      <ModuleFlags items={items} />
    </>
  );
}
