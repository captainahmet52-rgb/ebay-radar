import { redirect } from "next/navigation";

// Cüzdan artık Siparişler sayfasının içinde; eski bağlantılar buraya yönlenir.
export default function WalletRedirectPage() {
  redirect("/dashboard/orders#cuzdan");
}
