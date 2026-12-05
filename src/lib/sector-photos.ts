import type { SectorKey } from "./sectors";

// Sektör fotoğrafları (açık lisanslı; kaynakları public/randevu/credits.json'da).
// Fotoğrafçı kapağı işletme sahibinin sağladığı görseldir (2026-12-05).
export const SECTOR_PHOTO: Partial<Record<SectorKey, { src: string; alt: string }>> = {
  "dugun-salonu": { src: "/randevu/hero-hall-jpg.jpg", alt: "Ahşap oymalı, törensel bir salonun iç görünümü" },
  fotografci: { src: "/randevu/fotografci-kapak.jpg", alt: "Göl kıyısında, ahşap kayıkta oturan şapkalı gelin ve damat" },
  organizasyon: { src: "/randevu/wedding-table-setting.jpg", alt: "Kır temalı, sade bir organizasyon masası" },
  "sac-makyaj": { src: "/randevu/bride-lying-on-grand-staircase-dejan-nikolic.jpg", alt: "Pembe tüllü gelin, merdivenlerde uzanmış" },
};
