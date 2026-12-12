/* Full-screen pages without the site header and footer (the member login). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main>{children}</main>;
}
