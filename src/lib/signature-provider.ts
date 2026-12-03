import { AppError } from "./errors";

// İmza servis katmanı. Şu anki yöntem: ekranda çizilen imza + açık elektronik onay ("basit elektronik onay").
// Bu yöntem 5070 sayılı Elektronik İmza Kanunu kapsamında GÜVENLİ ELEKTRONİK İMZA DEĞİLDİR.
// İleride yetkili bir elektronik sertifika hizmet sağlayıcısı (e-imza / mobil imza) eklemek için aynı arayüzü uygulayan
// yeni bir sağlayıcı yazılır; sözleşme akışı (içerik özeti, imza kaydı, durum geçişi) değişmeden kalır.

export const CONSENT_TEXT = "Sözleşmenin tamamını okudum, içeriğini anladım ve elektronik ortamda onaylıyorum.";

export interface SignatureInput { name: string; image: string }
export interface SignatureProvider {
  key: string;
  label: string;
  qualified: boolean; // 5070 kapsamında güvenli elektronik imza mı
  parse(raw: unknown): SignatureInput;
}

export const canvasSignature: SignatureProvider = {
  key: "cizim",
  label: "Ekranda çizilen imza ve elektronik onay",
  qualified: false,
  parse(raw: unknown): SignatureInput {
    const b = (raw ?? {}) as Record<string, unknown>;
    const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
    const image = typeof b.image === "string" ? b.image : "";
    const bad: string[] = [];
    if (name.length < 3 || name.length > 120) bad.push("name");
    // Yalnızca PNG; çok küçük (boş tuval) ya da çok büyük görsel kabul edilmez.
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length < 800 || image.length > 300000) bad.push("image");
    if (bad.length) throw new AppError(422, "validation", bad);
    return { name, image };
  },
};
