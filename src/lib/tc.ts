// T.C. kimlik numarası: denetim ve maskeleme (veritabanı bağımlılığı yok).
export function validTc(tc: string): boolean {
  if (!/^[1-9]\d{10}$/.test(tc)) return false;
  const d = tc.split("").map(Number);
  const d10 = ((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10;
  const d11 = d.slice(0, 10).reduce((a, x) => a + x, 0) % 10;
  return (d10 + 10) % 10 === d[9] && d11 === d[10];
}
export const maskTc = (tc: string | null | undefined) => (tc && tc.length === 11 ? `${tc.slice(0, 3)}******${tc.slice(-2)}` : "");
