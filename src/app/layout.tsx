import type { ReactNode } from "react";
import { ErrorBoundary } from "../components/ErrorBoundary";
import "./globals.css";
import "./project-library.css";
import "./world-studio.css";
import "./world-summary.css";

export const metadata = {
  title: "Planet Maker – World Studio",
  icons: { icon: "/planet-maker.svg" },
  description:
    "Design entire planets for fiction, games, or simulations from a single control panel."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ErrorBoundary>
          <main>{children}</main>
        </ErrorBoundary>
      </body>
    </html>
  );
}
