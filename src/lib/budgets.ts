// Ana sayfa araması ve sektör sayfası için bütçe seçenekleri (veritabanı bağımlılığı yok).
export const BUDGETS: Array<{ key: string; label: string; max: number | null }> = [
  { key: "", label: "Tüm bütçeler", max: null },
  { key: "50000", label: "50.000 ₺'ye kadar", max: 50000 },
  { key: "100000", label: "100.000 ₺'ye kadar", max: 100000 },
  { key: "250000", label: "250.000 ₺'ye kadar", max: 250000 },
  { key: "500000", label: "500.000 ₺'ye kadar", max: 500000 },
];
export const budgetMax = (key: string | undefined) => BUDGETS.find((b) => b.key === key)?.max ?? null;
