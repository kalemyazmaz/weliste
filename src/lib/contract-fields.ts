// Sözleşme şablonu alanları (veritabanı bağımlılığı yok; istemci de kullanır).
// Şablonda {alan_adi} biçiminde yazılır; müşteri sözleşmesi oluşturulurken değerleriyle değiştirilir.

export const CONTRACT_FIELDS: Array<{ key: string; label: string }> = [
  { key: "musteri_adi", label: "Müşteri adı" },
  { key: "musteri_telefon", label: "Müşteri telefonu" },
  { key: "musteri_eposta", label: "Müşteri e-postası" },
  { key: "isletme_adi", label: "İşletme adı" },
  { key: "isletme_adresi", label: "İşletme adresi" },
  { key: "isletme_telefonu", label: "İşletme telefonu" },
  { key: "bugun", label: "Bugünün tarihi" },
  { key: "hizmet", label: "Hizmet (sıradaki randevu)" },
  { key: "randevu_tarihi", label: "Randevu tarihi" },
  { key: "randevu_saati", label: "Randevu saati" },
  { key: "toplam_tutar", label: "Toplam tutar" },
  { key: "odenen_tutar", label: "Ödenen tutar" },
  { key: "kalan_bakiye", label: "Kalan bakiye" },
];

// Bilinmeyen alanlar olduğu gibi bırakılır; boş değerler "........" ile doldurulur ki elle yazılabilsin.
export function fillContract(body: string, values: Record<string, string>): string {
  return body.replace(/\{([a-z_]+)\}/g, (m, key: string) => (key in values ? values[key] || "........................" : m));
}

export const DEFAULT_CONTRACT_TITLE = "Hizmet Sözleşmesi";

export const DEFAULT_CONTRACT_BODY = `1. TARAFLAR
Hizmet veren: {isletme_adi}
Adres: {isletme_adresi}
Telefon: {isletme_telefonu}

Hizmet alan: {musteri_adi}
Telefon: {musteri_telefon}
E-posta: {musteri_eposta}

2. HİZMETİN KONUSU VE TARİHİ
Hizmet: {hizmet}
Tarih ve saat: {randevu_tarihi} {randevu_saati}

3. ÜCRET VE ÖDEME
Toplam ücret: {toplam_tutar}
Alınan ön ödeme (kapora): {odenen_tutar}
Kalan tutar: {kalan_bakiye}
Kalan tutar hizmet günü, hizmet tamamlanmadan önce ödenir.

4. İPTAL VE ERTELEME
Hizmet alan, hizmet tarihinden en az 30 gün önce yazılı olarak bildirmek koşuluyla tarihi bir kez erteleyebilir.
Hizmet alanın iptali hâlinde alınan ön ödeme iade edilmez.
Hizmet verenin kendi kusuruyla hizmeti verememesi hâlinde alınan ödemenin tamamı iade edilir.

5. GENEL HÜKÜMLER
Taraflar, kişisel verilerin yalnızca bu sözleşmenin ifası amacıyla işleneceğini kabul eder.
Bu sözleşme iki nüsha olarak {bugun} tarihinde düzenlenmiş ve taraflarca okunarak imzalanmıştır.`;
