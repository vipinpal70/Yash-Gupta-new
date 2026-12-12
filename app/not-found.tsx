import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center px-5">
      <div className="text-center">
        <div className="font-display text-8xl font-extrabold tracking-tight text-accent">404</div>
        <h1 className="mt-4 font-display text-3xl font-bold">This page isn’t on the chart.</h1>
        <p className="mt-2 text-body">The link may be old or mistyped.</p>
        <Link href="/" className="btn-grad mt-8 inline-flex rounded-full px-6 py-3 font-semibold">
          Back to the homepage
        </Link>
      </div>
    </div>
  );
}
