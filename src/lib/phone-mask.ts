// Telefon maskeleme (istemci ve sunucuda kullanılabilir). "905321234567" → "+90 532 *** ** 67"
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length < 6) return "•••";
  const cc = d.length > 10 ? d.slice(0, d.length - 10) : "";
  return `${cc ? `+${cc} ` : ""}${d.slice(-10, -7)} *** ** ${d.slice(-2)}`;
}
