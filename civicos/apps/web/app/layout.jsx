import "./layout.css";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
export const metadata = {
    title: { default: "CivicOS", template: "%s · CivicOS" },
    description: "Intelligence for Better Cities. AI-powered urban intelligence platform.",
};
export default function RootLayout({ children }) {
    return (<html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>);
}
