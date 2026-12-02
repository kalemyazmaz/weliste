// Personel avatarı: profil fotoğrafı (yoksa baş harfler ve takvim rengi). Çevrimiçi personelde dönen, parlayan gradyan halka.
export function StaffAvatar({ name, photo, color, online, size = 44, className }: {
  name: string; photo?: string | null; color?: string | null; online?: boolean; size?: number; className?: string;
}) {
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toLocaleUpperCase("tr-TR") || "?";
  return (
    <span className={`sav${online ? " is-online" : ""}${className ? ` ${className}` : ""}`} style={{ ["--sav" as string]: `${size}px` }}
      title={online ? `${name} · çevrimiçi` : name}>
      {photo
        ? <img src={photo} alt="" width={size} height={size} /> /* eslint-disable-line @next/next/no-img-element */
        : <span className="sav__ini" style={color ? { background: color } : undefined} aria-hidden="true">{initials}</span>}
      {online && <span className="sr-only">çevrimiçi</span>}
    </span>
  );
}
