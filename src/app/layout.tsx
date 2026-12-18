import type { Metadata } from 'next';
import { ThemeProvider } from './components/theme-provider';
import './globals.css';

export const metadata: Metadata = {
  title: 'ReelStudio',
  description: 'Generate narrated educational Reels for students.',
  icons: {
    icon: '/reelstudio-app-icon.png',
    apple: '/reelstudio-app-icon.png',
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try { if (localStorage.getItem('reelstudio-theme') === 'dark') document.documentElement.dataset.theme = 'dark'; } catch {}" }} />
      </head>
      <body><ThemeProvider>{children}</ThemeProvider></body>
    </html>
  );
}
