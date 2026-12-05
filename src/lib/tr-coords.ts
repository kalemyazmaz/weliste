// İl merkezlerinin yaklaşık koordinatları (enlem, boylam) ve mesafe hesabı. Veritabanı bağımlılığı yok.
// Kaynak: TurkiyeAPI (api.turkiyeapi.dev), 2026-12-05. Yakındaki firmalar il merkezleri arasındaki kuş uçuşu mesafeyle sıralanır.

export const PROVINCE_COORDS: Record<string, readonly [number, number]> = {
  "Adana": [37.0017, 35.3289],
  "Adıyaman": [37.7647, 38.2786],
  "Afyonkarahisar": [38.7503, 30.5567],
  "Ağrı": [39.7194, 43.0506],
  "Aksaray": [38.3667, 34.0333],
  "Amasya": [40.6497, 35.8353],
  "Ankara": [39.9208, 32.8541],
  "Antalya": [36.8841, 30.7056],
  "Ardahan": [41.1083, 42.7],
  "Artvin": [41.1822, 41.8189],
  "Aydın": [37.8444, 27.8456],
  "Balıkesir": [39.6486, 27.8825],
  "Bartın": [41.6333, 32.3333],
  "Batman": [37.8833, 41.1333],
  "Bayburt": [40.25, 40.2167],
  "Bilecik": [40.1456, 29.9792],
  "Bingöl": [38.885, 40.4986],
  "Bitlis": [38.3953, 42.1236],
  "Bolu": [40.7353, 31.6064],
  "Burdur": [37.7211, 30.2906],
  "Bursa": [40.1822, 29.0611],
  "Çanakkale": [40.1556, 26.4144],
  "Çankırı": [40.6, 33.6167],
  "Çorum": [40.5506, 34.9556],
  "Denizli": [37.7764, 29.0861],
  "Diyarbakır": [37.9142, 40.2306],
  "Düzce": [40.8333, 31.1667],
  "Edirne": [41.6708, 26.5556],
  "Elazığ": [38.6806, 39.2264],
  "Erzincan": [39.75, 39.5],
  "Erzurum": [39.9086, 41.2769],
  "Eskişehir": [39.7764, 30.5206],
  "Gaziantep": [37.0667, 37.3833],
  "Giresun": [40.9167, 38.4],
  "Gümüşhane": [40.45, 39.4833],
  "Hakkari": [37.5833, 43.7333],
  "Hatay": [36.2, 36.1667],
  "Iğdır": [39.9167, 44.0333],
  "Isparta": [37.7667, 30.55],
  "İstanbul": [41.0138, 28.9497],
  "İzmir": [38.4188, 27.1287],
  "Kahramanmaraş": [37.5833, 36.9333],
  "Karabük": [41.2, 32.6333],
  "Karaman": [37.1833, 33.2167],
  "Kars": [40.6083, 43.0833],
  "Kastamonu": [41.3889, 33.7822],
  "Kayseri": [38.7311, 35.4789],
  "Kırıkkale": [39.85, 33.5167],
  "Kırklareli": [41.7333, 27.2167],
  "Kırşehir": [39.1422, 34.1706],
  "Kilis": [36.7167, 37.1167],
  "Kocaeli": [40.7667, 29.9167],
  "Konya": [37.8667, 32.4833],
  "Kütahya": [39.4167, 29.9833],
  "Malatya": [38.355, 38.305],
  "Manisa": [38.6136, 27.4269],
  "Mardin": [37.3111, 40.7436],
  "Mersin": [36.8, 34.6333],
  "Muğla": [37.2167, 28.3667],
  "Muş": [38.7444, 41.4961],
  "Nevşehir": [38.6244, 34.7231],
  "Niğde": [37.9667, 34.6833],
  "Ordu": [40.9833, 37.8833],
  "Osmaniye": [37.0667, 36.25],
  "Rize": [41.0208, 40.5236],
  "Sakarya": [40.7667, 30.4167],
  "Samsun": [41.2864, 36.3314],
  "Siirt": [37.9444, 41.9333],
  "Sinop": [42.0236, 35.1531],
  "Sivas": [39.7472, 37.0175],
  "Şanlıurfa": [37.15, 38.8],
  "Şırnak": [37.5167, 42.4667],
  "Tekirdağ": [40.9833, 27.5167],
  "Tokat": [40.3167, 36.55],
  "Trabzon": [41, 39.7333],
  "Tunceli": [39.1167, 39.5333],
  "Uşak": [38.6833, 29.4167],
  "Van": [38.5, 43.4],
  "Yalova": [40.65, 29.2667],
  "Yozgat": [39.8167, 34.8167],
  "Zonguldak": [41.45, 31.8],
};

// İki nokta arası kuş uçuşu mesafe (km, haversine).
export function distanceKm(a: readonly [number, number], b: readonly [number, number]): number {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Konuma en yakın il (il merkezine göre).
export function nearestProvince(lat: number, lng: number): string {
  let best = "", d = Infinity;
  for (const [name, ll] of Object.entries(PROVINCE_COORDS)) { const x = distanceKm([lat, lng], ll); if (x < d) { d = x; best = name; } }
  return best;
}

// Serbest yazılmış il adını listedeki ile eşler (büyük/küçük harf ve boşluk farkı yok sayılır).
export function matchProvince(city: string): string | null {
  const f = city.trim().toLocaleLowerCase("tr-TR");
  return Object.keys(PROVINCE_COORDS).find((p) => p.toLocaleLowerCase("tr-TR") === f) ?? null;
}
