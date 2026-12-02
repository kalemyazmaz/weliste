import { getDb } from "@/lib/db";
import { listAdminUsers } from "@/lib/admin";
import { UsersTable } from "./UsersTable";

export const dynamic = "force-dynamic";

// Kullanıcılar: platform hesapları (işletme sahipleri ve ekip üyeleri).
export default async function UsersPage() {
  const users = await listAdminUsers(getDb());
  return (
    <>
      <div className="adm-head"><div><h1>Kullanıcılar</h1><p>Platform hesapları. Hesapları yönetici yapabilir ya da devre dışı bırakabilirsiniz; devre dışı hesaplar giriş yapamaz ve açık oturumları kapanır. Randevu alan müşteriler hesap açmaz; onlar firmaların müşteri listesindedir.</p></div></div>
      <UsersTable users={users} />
    </>
  );
}
