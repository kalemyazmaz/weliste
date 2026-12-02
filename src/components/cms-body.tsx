import type { ReactNode } from "react";

// İçerik sayfası biçimlendirici: küçük, güvenli bir Markdown alt kümesi. HTML yorumlanmaz; her şey React öğesi olarak üretilir.
// Desteklenen: ## / ### başlık, paragraf, - madde, 1. madde, > alıntı, **kalın**, *eğik*, [metin](adres).

const safeHref = (h: string) => (/^\/(?!\/)/.test(h) || /^https:\/\//.test(h) || /^mailto:[^\s]+$/.test(h) || /^tel:[+\d\s]+$/.test(h) ? h : null);

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1]) out.push(<strong key={k}>{m[1]}</strong>);
    else if (m[2]) out.push(<em key={k}>{m[2]}</em>);
    else {
      const href = safeHref(m[4]);
      out.push(href ? <a key={k} href={href} {...(href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{m[3]}</a> : m[3]);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function CmsBody({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <>
      {blocks.map((b, bi) => {
        const k = `b${bi}`;
        if (b.startsWith("### ")) return <h3 key={k}>{inline(b.slice(4), k)}</h3>;
        if (b.startsWith("## ")) return <h2 key={k}>{inline(b.slice(3), k)}</h2>;
        if (b.startsWith("# ")) return <h2 key={k}>{inline(b.slice(2), k)}</h2>;
        const lines = b.split("\n");
        if (lines.every((l) => /^[-*] /.test(l))) return <ul key={k}>{lines.map((l, i) => <li key={i}>{inline(l.slice(2), `${k}-${i}`)}</li>)}</ul>;
        if (lines.every((l) => /^\d+[.)] /.test(l))) return <ol key={k}>{lines.map((l, i) => <li key={i}>{inline(l.replace(/^\d+[.)] /, ""), `${k}-${i}`)}</li>)}</ol>;
        if (lines.every((l) => l.startsWith(">"))) return <blockquote key={k}>{inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "), k)}</blockquote>;
        return <p key={k}>{lines.flatMap((l, i) => (i ? [<br key={`br${i}`} />, ...inline(l, `${k}-${i}`)] : inline(l, `${k}-${i}`)))}</p>;
      })}
    </>
  );
}
