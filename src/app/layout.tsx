import type { Metadata } from 'next';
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
  return <html lang="en"><body>{children}</body></html>;
}
