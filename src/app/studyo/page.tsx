import { permanentRedirect } from "next/navigation";

// Eski adres: tanıtım sayfası "İşletmeler için" bölümüne taşındı.
export default function StudyoRedirect() {
  permanentRedirect("/isletmeler");
}
