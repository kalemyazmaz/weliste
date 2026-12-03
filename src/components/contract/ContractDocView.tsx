import type { RDoc } from "@/lib/contract-layout";

// Sözleşme belgesi (A4 benzeri kâğıt). Panel önizlemesi, sözleşme ayrıntısı ve müşteri imza sayfası aynı görünümü kullanır.
export function ContractDocView({ doc, footer }: { doc: RDoc; footer?: string }) {
  return (
    <article className="cdoc">
      {(doc.logo || doc.business) && (
        <header className="cdoc__head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {doc.logo ? <img src={doc.logo} alt="" className="cdoc__logo" /> : <span />}
          {doc.business && <div className="cdoc__biz"><strong>{doc.business.name}</strong>{doc.business.lines.map((l, i) => <span key={i}>{l}</span>)}</div>}
        </header>
      )}
      <h1 className="cdoc__title">{doc.title}</h1>
      {doc.description && <p className="cdoc__desc">{doc.description}</p>}
      {doc.blocks.map((b, i) => {
        if (b.type === "page_break") return <hr key={i} className="cdoc__break" aria-label="Sayfa sonu" />;
        if (b.type === "heading") return <h2 key={i} className="cdoc__h">{b.text}</h2>;
        if (b.type === "text") return <p key={i} className="cdoc__p">{b.text}</p>;
        if (b.type === "clause") return <section key={i} className="cdoc__clause"><h3>{b.no}. {b.title}</h3><p>{b.text}</p></section>;
        if (b.type === "table") return (
          <section key={i} className="cdoc__table"><h3>{b.title}</h3>
            <dl>{b.rows.map(([k, v], j) => <div key={j}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </section>
        );
        if (b.type === "grid") return (
          <section key={i} className="cdoc__table"><h3>{b.title}</h3>
            <div className="cdoc__scroll"><table><thead><tr>{b.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{b.rows.length ? b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>) : <tr><td colSpan={b.head.length}>Kayıt yok</td></tr>}</tbody></table></div>
            {b.foot.length > 0 && <dl className="cdoc__foot">{b.foot.map(([k, v]) => <div key={k} className={/^Toplam|^Kalan/.test(k) ? "is-strong" : ""}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          </section>
        );
        if (b.type === "signatures") return (
          <section key={i} className="cdoc__sigs">
            {b.parties.map((p) => (
              <div key={p.party} className="cdoc__sig">
                <small>{p.label}</small><strong>{p.name}</strong>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <div className="cdoc__sigimg">{p.image ? <img src={p.image} alt={`${p.label} imzası`} /> : null}</div>
                <small>{p.signedAt ? `Elektronik onay: ${new Date(p.signedAt).toLocaleString("tr-TR")}` : "İmza"}</small>
              </div>
            ))}
          </section>
        );
        return null;
      })}
      {footer && <footer className="cdoc__footer">{footer}</footer>}
    </article>
  );
}
