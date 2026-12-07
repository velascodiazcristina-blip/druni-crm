import "./globals.css";
import Link from "next/link";

export const metadata = {
  title: "Druni CRM",
  description: "Customer CRM for Druni · invented data for a university project",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <div className="bar">
            <Link href="/" className="brand">Druni CRM</Link>
            <nav>
              <Link href="/contactos">Contacts</Link>
              <Link href="/segmentos">Segments</Link>
              <Link href="/calidad">Data quality</Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
