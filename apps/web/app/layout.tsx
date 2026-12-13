import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope/index.css";
import { CoverProvider } from "@/components/CoverContext";
import "./globals.css";
export const metadata: Metadata = {
  title: "ALTER by bostoncrew | Моделирование жизненных сценариев",
  description:
    "У вашей жизни больше одного будущего. Исследуйте, как ваши цели, опыт и ежедневные решения могут повлиять на дальнейшие события.",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f7f8fc",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-scroll-behavior="smooth">
      <body>
        <CoverProvider>{children}</CoverProvider>
      </body>
    </html>
  );
}
