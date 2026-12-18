import { ThemeToggle } from '../components/theme-provider';

export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <main className="auth-page"><ThemeToggle className="auth-theme-toggle" />{children}</main>;
}
