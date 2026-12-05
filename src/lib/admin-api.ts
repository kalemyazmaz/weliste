import { Db } from "./db";
import { AppError } from "./errors";
import type { Actor } from "./admin-audit";
import { deleteReview, moderateReview, saveSectorSetting, setTenantApproval, updateSubscription } from "./admin-platform";
import { createPayment, deleteCampaign, deletePayment, saveCampaign, setCommissionRate, setPaymentStatus } from "./admin-billing";
import { deleteAnnouncement, deletePage, saveAnnouncement, savePage } from "./admin-content";
import { adminTicketAction, getAdminTicket } from "./support";
import { adminCreateTenant, adminCreateUser, adminUpdateTenant, adminUpdateTenantContent } from "./admin-accounts";

// Yönetim uç noktalarının kaynak tablosu: /api/admin/<kaynak> ve /api/admin/<kaynak>/<id>.
type Handler = {
  create?: (db: Db, a: Actor, body: unknown) => Promise<unknown>;
  get?: (db: Db, a: Actor, id: string) => Promise<unknown>;
  update?: (db: Db, a: Actor, id: string, body: unknown) => Promise<unknown>;
  remove?: (db: Db, a: Actor, id: string) => Promise<unknown>;
};

export const ADMIN_RESOURCES: Record<string, Handler> = {
  tenants: {
    create: (db, a, b) => adminCreateTenant(db, a, b),
    update: (db, a, id, b) => {
      const kind = (b as Record<string, unknown> | null)?.kind;
      if (kind === "approval") return setTenantApproval(db, a, id, b);
      if (kind === "subscription") return updateSubscription(db, a, id, b);
      if (kind === "details") return adminUpdateTenant(db, a, id, b);
      if (kind === "content") return adminUpdateTenantContent(db, a, id, b);
      throw new AppError(422, "validation", ["kind"]);
    },
  },
  users: { create: (db, a, b) => adminCreateUser(db, a, b) },
  sectors: { update: (db, a, id, b) => saveSectorSetting(db, a, id, b) },
  reviews: { update: (db, a, id, b) => moderateReview(db, a, id, b), remove: (db, a, id) => deleteReview(db, a, id) },
  payments: { create: async (db, a, b) => ({ id: await createPayment(db, a, b) }), update: (db, a, id, b) => setPaymentStatus(db, a, id, b), remove: (db, a, id) => deletePayment(db, a, id) },
  campaigns: { create: async (db, a, b) => ({ id: await saveCampaign(db, a, null, b) }), update: (db, a, id, b) => saveCampaign(db, a, id, b), remove: (db, a, id) => deleteCampaign(db, a, id) },
  commissions: { update: (db, a, id, b) => setCommissionRate(db, a, id, b) },
  announcements: { create: async (db, a, b) => ({ id: await saveAnnouncement(db, a, null, b) }), update: (db, a, id, b) => saveAnnouncement(db, a, id, b), remove: (db, a, id) => deleteAnnouncement(db, a, id) },
  pages: { create: async (db, a, b) => ({ id: await savePage(db, a, null, b) }), update: (db, a, id, b) => savePage(db, a, id, b), remove: (db, a, id) => deletePage(db, a, id) },
  tickets: { get: (db, _a, id) => getAdminTicket(db, id), update: (db, a, id, b) => adminTicketAction(db, a, id, b) },
};

export function adminHandler(resource: string, op: keyof Handler) {
  const h = ADMIN_RESOURCES[resource]?.[op];
  if (!h) throw new AppError(404, "not_found");
  return h;
}
