import { change, type Comparison, type Metrics } from "@/lib/period-compare";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
const lastDay = (to: string) => { const x = new Date(`${to}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

type Row = { label: string; get: (m: Metrics) => number; fmt: (n: number) => string; lowerIsBetter?: boolean };

function Delta({ cur, prev, lowerIsBetter }: { cur: number; prev: number; lowerIsBetter?: boolean }) {
  const c = change(cur, prev);
  if (c === null) return <small className="pc-d">—</small>;
  const good = lowerIsBetter ? c < 0 : c > 0;
  return <small className={`pc-d ${c === 0 ? "" : good ? "is-up" : "is-down"}`}>{c > 0 ? "▲" : c < 0 ? "▼" : ""} %{Math.abs(c).toLocaleString("tr-TR")}</small>;
}

// Dönem karşılaştırma: seçili dönem, önceki eşit dönem ve geçen yılın aynı dönemi; altta bu yıl / geçen yıl aylık gelir.
export function ComparePanel({ c }: { c: Comparison }) {
  const num = (n: number) => n.toLocaleString("tr-TR");
  const pct = (n: number) => `%${n.toLocaleString("tr-TR")}`;
  const rows: Row[] = [
    { label: "Gelir", get: (m) => m.income, fmt: TL },
    { label: "Gider", get: (m) => m.expense, fmt: TL, lowerIsBetter: true },
    { label: "Net", get: (m) => m.net, fmt: TL },
    { label: "Tahsilat sayısı", get: (m) => m.incomeCount, fmt: num },
    { label: "Ortalama tahsilat", get: (m) => m.avgIncome, fmt: TL },
    { label: "Randevu", get: (m) => m.appts, fmt: num },
    { label: "Tamamlanan randevu", get: (m) => m.completed, fmt: num },
    { label: "İptal edilen randevu", get: (m) => m.cancelled, fmt: num, lowerIsBetter: true },
    { label: "Yeni müşteri", get: (m) => m.newCustomers, fmt: num },
  ];
  const venueRows: Row[] = c.metrics[0].venue ? [
    { label: "Satılan seans", get: (m) => m.venue!.sold, fmt: num },
    { label: "Doluluk", get: (m) => m.venue!.occupancy, fmt: pct },
    { label: "Sözleşme tutarı", get: (m) => m.venue!.contractTl, fmt: TL },
    { label: "Ortalama sözleşme", get: (m) => m.venue!.avgContract, fmt: TL },
    { label: "Toplam misafir", get: (m) => m.venue!.guests, fmt: num },
    { label: "Yeni teklif / kayıt", get: (m) => m.venue!.offers, fmt: num },
    { label: "Rezervasyona dönüşüm", get: (m) => m.venue!.conversion, fmt: pct },
    { label: "İptal edilen seans", get: (m) => m.venue!.cancelled, fmt: num, lowerIsBetter: true },
  ] : [];
  const max = Math.max(1, ...c.months.flatMap((x) => [x.thisYear, x.lastYear]));
  const sumThis = c.months.reduce((a, x) => a + x.thisYear, 0), sumLast = c.months.reduce((a, x) => a + x.lastYear, 0);

  const table = (title: string | null, list: Row[]) => (
    <table className="pc-table">
      {title && <caption>{title}</caption>}
      <thead><tr><th scope="col">Gösterge</th>{c.windows.map((w, i) => <th key={i} scope="col">{w.label}<small>{day(w.from)} – {day(lastDay(w.to))}</small></th>)}</tr></thead>
      <tbody>
        {list.map((r) => (
          <tr key={r.label}>
            <th scope="row">{r.label}</th>
            <td><b>{r.fmt(r.get(c.metrics[0]))}</b></td>
            <td>{r.fmt(r.get(c.metrics[1]))}<Delta cur={r.get(c.metrics[0])} prev={r.get(c.metrics[1])} lowerIsBetter={r.lowerIsBetter} /></td>
            <td>{r.fmt(r.get(c.metrics[2]))}<Delta cur={r.get(c.metrics[0])} prev={r.get(c.metrics[2])} lowerIsBetter={r.lowerIsBetter} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <section className="rp-card pc">
      <h2>Dönem karşılaştırma</h2>
      <p className="ca-muted">Seçili dönem; hemen önceki eşit uzunluktaki dönem ve geçen yılın aynı tarihleriyle. Oklar bu döneme göre değişimi gösterir.</p>
      <div className="pc-scroll">{table(null, rows)}</div>
      {venueRows.length > 0 && <div className="pc-scroll">{table("Salon ve seanslar", venueRows)}</div>}
      <div className="pc-months">
        <h3>Aylık gelir: {c.year} ve {c.year - 1}</h3>
        <p className="pc-legend"><span className="pc-k pc-k--now" />{c.year}: <b>{TL(sumThis)}</b><span className="pc-k pc-k--last" />{c.year - 1}: <b>{TL(sumLast)}</b>
          {sumLast > 0 && <Delta cur={sumThis} prev={sumLast} />}</p>
        <div className="pc-bars" role="img" aria-label={`${c.year} ve ${c.year - 1} aylık gelir karşılaştırması`}>
          {c.months.map((x) => (
            <div key={x.month} className="pc-col" title={`${MONTHS[x.month - 1]} · ${c.year}: ${TL(x.thisYear)} · ${c.year - 1}: ${TL(x.lastYear)}`}>
              <div className="pc-pair">
                <i className="pc-bar pc-bar--last" style={{ height: `${(x.lastYear / max) * 100}%` }} />
                <i className="pc-bar pc-bar--now" style={{ height: `${(x.thisYear / max) * 100}%` }} />
              </div>
              <span>{MONTHS[x.month - 1]}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
