import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { RDoc } from "./contract-layout";

// Sözleşme PDF'i (A4): firma başlığı ve logosu, maddeler, tablolar, imza alanları, üst / alt bilgi ve sayfa numarası.
// Türkçe karakterler için DejaVu Sans gömülür.

const W = 595.28, H = 841.89, MX = 50, TOP = 56, BOTTOM = 64;
const INK = rgb(0.13, 0.15, 0.16), MUTED = rgb(0.42, 0.45, 0.46), LINE = rgb(0.84, 0.85, 0.85), FILL = rgb(0.95, 0.95, 0.94);

let fontCache: Promise<{ regular: Uint8Array; bold: Uint8Array }> | null = null;
function fonts() {
  fontCache ??= (async () => {
    const dir = join(process.cwd(), "node_modules", "dejavu-fonts-ttf", "ttf");
    const [regular, bold] = await Promise.all([readFile(join(dir, "DejaVuSans.ttf")), readFile(join(dir, "DejaVuSans-Bold.ttf"))]);
    return { regular: new Uint8Array(regular), bold: new Uint8Array(bold) };
  })();
  return fontCache;
}

async function embedDataUrl(pdf: PDFDocument, url: string | null): Promise<PDFImage | null> {
  if (!url) return null;
  const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m) return null;
  try {
    const bytes = Buffer.from(m[2], "base64");
    return m[1] === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch { return null; }
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const cand = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(cand, size) <= width) { line = cand; continue; }
      if (line) out.push(line);
      // Tek kelime satırdan uzunsa harf harf bölünür.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width) {
        let i = w.length;
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
        out.push(w.slice(0, i)); w = w.slice(i);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

export interface PdfOptions { headerText?: string; footerText?: string; pageNumbers?: boolean; hash?: string | null; watermark?: string | null; generatedAt?: Date }

export async function contractPdf(doc: RDoc, opt: PdfOptions = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const f = await fonts();
  const reg = await pdf.embedFont(f.regular, { subset: true });
  const bold = await pdf.embedFont(f.bold, { subset: true });
  pdf.setTitle(`${doc.title}${doc.no ? ` · ${doc.no}` : ""}`);
  pdf.setCreator("Weliste");
  pdf.setProducer("Weliste");
  const logo = await embedDataUrl(pdf, doc.logo);
  const sigImgs = new Map<string, PDFImage | null>();
  for (const b of doc.blocks) if (b.type === "signatures") for (const p of b.parties) sigImgs.set(p.party, await embedDataUrl(pdf, p.image));

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const CW = W - MX * 2;
  const newPage = () => {
    page = pdf.addPage([W, H]);
    pages.push(page);
    y = H - TOP;
    if (pages.length > 1) {
      // Devam sayfalarında kısa üst bilgi.
      page.drawText(doc.business?.name ?? doc.title, { x: MX, y: H - 34, size: 8, font: bold, color: MUTED });
      const r = doc.no ? `Sözleşme No ${doc.no}` : "";
      if (r) page.drawText(r, { x: W - MX - reg.widthOfTextAtSize(r, 8), y: H - 34, size: 8, font: reg, color: MUTED });
      page.drawLine({ start: { x: MX, y: H - 40 }, end: { x: W - MX, y: H - 40 }, thickness: 0.5, color: LINE });
    }
  };
  const ensure = (h: number) => { if (y - h < BOTTOM) newPage(); };
  const text = (s: string, x: number, size: number, font: PDFFont = reg, color = INK) => page.drawText(s, { x, y, size, font, color });
  const para = (s: string, size = 9.5, font: PDFFont = reg, color = INK, indent = 0, lh = size * 1.42) => {
    for (const line of wrap(s, font, size, CW - indent)) { ensure(lh); y -= lh; if (line) text(line, MX + indent, size, font, color); }
  };

  newPage();
  // Başlık bölümü: logo solda, firma bilgisi sağda.
  if (logo || doc.business) {
    let top = y;
    if (logo) {
      const s = Math.min(150 / logo.width, 52 / logo.height, 1);
      page.drawImage(logo, { x: MX, y: top - logo.height * s, width: logo.width * s, height: logo.height * s });
    }
    if (doc.business) {
      const lines = [doc.business.name, ...doc.business.lines];
      let yy = top - 10;
      lines.forEach((l, i) => {
        const font = i === 0 ? bold : reg, size = i === 0 ? 11 : 8.5;
        for (const w of wrap(l, font, size, 260)) { page.drawText(w, { x: W - MX - font.widthOfTextAtSize(w, size), y: yy, size, font, color: i === 0 ? INK : MUTED }); yy -= size + 4; }
      });
      top = Math.min(top - 56, yy);
    } else top -= 56;
    y = top - 4;
    page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.8, color: LINE });
    y -= 6;
  }
  if (opt.headerText) para(opt.headerText, 8.5, reg, MUTED);
  y -= 14;
  for (const l of wrap(doc.title.toLocaleUpperCase("tr-TR"), bold, 15, CW)) { ensure(22); y -= 20; text(l, (W - bold.widthOfTextAtSize(l, 15)) / 2, 15, bold); }
  if (doc.description) for (const l of wrap(doc.description, reg, 8.5, CW)) { ensure(14); y -= 13; text(l, (W - reg.widthOfTextAtSize(l, 8.5)) / 2, 8.5, reg, MUTED); }
  y -= 10;

  for (const b of doc.blocks) {
    if (b.type === "page_break") { newPage(); continue; }
    if (b.type === "heading") { ensure(30); y -= 10; para(b.text, 11, bold); y -= 2; continue; }
    if (b.type === "text") { para(b.text); y -= 6; continue; }
    if (b.type === "clause") {
      ensure(32); y -= 6;
      para(`${b.no}. ${b.title}`, 10, bold);
      para(b.text, 9.5, reg, INK, 12);
      y -= 4; continue;
    }
    if (b.type === "table") {
      ensure(40); y -= 8; para(b.title, 10.5, bold); y -= 4;
      const lw = CW * 0.32;
      for (const [k, v] of b.rows) {
        const lines = wrap(v, reg, 9, CW - lw - 12);
        const labels = wrap(k, reg, 8.5, lw - 12);
        const h = Math.max(lines.length, labels.length) * 12.5 + 7;
        ensure(h);
        page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.4, color: LINE });
        labels.forEach((l, i) => page.drawText(l, { x: MX + 4, y: y - 12 - i * 12.5, size: 8.5, font: reg, color: MUTED }));
        lines.forEach((l, i) => page.drawText(l, { x: MX + lw, y: y - 12 - i * 12.5, size: 9, font: reg, color: INK }));
        y -= h;
      }
      page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.4, color: LINE });
      y -= 6; continue;
    }
    if (b.type === "grid") {
      ensure(80); y -= 8; para(b.title, 10.5, bold); y -= 4;
      const n = b.head.length;
      const widths = n === 4 ? [0.2, 0.42, 0.2, 0.18] : n === 3 ? [0.28, 0.52, 0.2] : Array(n).fill(1 / n);
      const xs = widths.reduce<number[]>((a, w, i) => { a.push(i === 0 ? MX : a[i - 1] + widths[i - 1] * CW); return a; }, []);
      const row = (cells: string[], font: PDFFont, fill: boolean) => {
        const wrapped = cells.map((c, i) => wrap(c, font, 8.5, widths[i] * CW - 10));
        const h = Math.max(...wrapped.map((w) => w.length)) * 12 + 8;
        ensure(h);
        if (fill) page.drawRectangle({ x: MX, y: y - h, width: CW, height: h, color: FILL });
        wrapped.forEach((ls, i) => ls.forEach((l, j) => page.drawText(l, { x: xs[i] + 5, y: y - 12 - j * 12, size: 8.5, font, color: INK })));
        y -= h;
        page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.4, color: LINE });
      };
      row(b.head, bold, true);
      if (b.rows.length === 0) row(["—", "Kayıt yok", ...Array(Math.max(0, n - 2)).fill("")], reg, false);
      for (const r of b.rows) row(r, reg, false);
      for (const [k, v] of b.foot) {
        ensure(16);
        y -= 14;
        const strong = /^Toplam|^Kalan/.test(k);
        const font = strong ? bold : reg;
        page.drawText(k, { x: W - MX - 210, y, size: 9, font, color: strong ? INK : MUTED });
        page.drawText(v, { x: W - MX - font.widthOfTextAtSize(v, 9.5), y, size: 9.5, font, color: INK });
      }
      y -= 8; continue;
    }
    if (b.type === "signatures") {
      const bh = 120, bw = (CW - 20) / 2;
      ensure(bh + 24); y -= 20;
      b.parties.forEach((p, i) => {
        const x = MX + i * (bw + 20);
        page.drawRectangle({ x, y: y - bh, width: bw, height: bh, borderColor: LINE, borderWidth: 0.8 });
        page.drawText(p.label, { x: x + 10, y: y - 16, size: 8, font: reg, color: MUTED });
        wrap(p.name || " ", bold, 9.5, bw - 20).slice(0, 2).forEach((l, j) => page.drawText(l, { x: x + 10, y: y - 30 - j * 12, size: 9.5, font: bold, color: INK }));
        const img = sigImgs.get(p.party) ?? null;
        if (img) {
          const s = Math.min((bw - 30) / img.width, 46 / img.height);
          page.drawImage(img, { x: x + (bw - img.width * s) / 2, y: y - 98, width: img.width * s, height: img.height * s });
        }
        page.drawLine({ start: { x: x + 10, y: y - 102 }, end: { x: x + bw - 10, y: y - 102 }, thickness: 0.5, color: LINE });
        const foot = p.signedAt ? `Elektronik onay: ${new Date(p.signedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}` : "İmza";
        page.drawText(foot, { x: x + 10, y: y - 113, size: 7, font: reg, color: MUTED });
      });
      y -= bh + 8; continue;
    }
  }

  // Alt bilgi ve sayfa numarası her sayfaya.
  const gen = (opt.generatedAt ?? new Date()).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: MX, y: 44 }, end: { x: W - MX, y: 44 }, thickness: 0.5, color: LINE });
    const left = [opt.footerText, `Oluşturulma: ${gen}`].filter(Boolean).join(" · ");
    for (const [j, l] of wrap(left, reg, 7, CW - 80).slice(0, 2).entries()) p.drawText(l, { x: MX, y: 32 - j * 9, size: 7, font: reg, color: MUTED });
    if (opt.pageNumbers !== false) { const t = `Sayfa ${i + 1} / ${pages.length}`; p.drawText(t, { x: W - MX - reg.widthOfTextAtSize(t, 7.5), y: 32, size: 7.5, font: reg, color: MUTED }); }
    if (opt.hash) p.drawText(`Belge özeti (SHA-256): ${opt.hash}`, { x: MX, y: 14, size: 5.5, font: reg, color: MUTED });
    if (opt.watermark) {
      const s = 54, t = opt.watermark;
      p.drawText(t, { x: (W - bold.widthOfTextAtSize(t, s)) / 2 + 40, y: H / 2 - 40, size: s, font: bold, color: rgb(0.88, 0.88, 0.88), rotate: degrees(35), opacity: 0.5 });
    }
  });
  return pdf.save();
}
