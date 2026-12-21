import { ThemeScript } from "@/components/layout/theme-script";
import { AmazonShell } from "./amazon-shell";

export default function AmazonLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ThemeScript />
      <AmazonShell>{children}</AmazonShell>
    </>
  );
}
