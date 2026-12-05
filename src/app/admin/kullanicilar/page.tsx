import { getDb } from "@/lib/db";
import { listAdminUsers } from "@/lib/admin";
import { listAdminTenants } from "@/lib/admin-platform";
import { UsersTable } from "./UsersTable";

export const dynamic = "force-dynamic";

// Kullanıcılar: platform hesapları (işletme sahipleri ve ekip üyeleri).
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const db = getDb();
  const [users, tenants] = await Promise.all([listAdminUsers(db), listAdminTenants(db)]);
  const { firma } = await searchParams;
  return (
    <>
      <div className="adm-head"><div><h1>Kullanıcılar</h1><p>Platform hesapları. Yeni hesap açabilir, e-postasını değiştirebilir, geçici şifre oluşturabilir ve işletmelere sahip ya da ekip üyesi olarak ekleyebilirsiniz. Devre dışı hesaplar giriş yapamaz. Randevu alan müşteriler hesap açmaz; onlar firmaların müşteri listesindedir.</p></div></div>
      <UsersTable users={users} tenants={tenants.map((t) => ({ id: t.id, name: t.name }))} initialTenant={firma ?? ""} />
    </>
  );
}
