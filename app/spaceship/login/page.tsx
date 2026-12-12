import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth/admin";
import { scalar } from "@/lib/db";
import AdminLoginForm from "./AdminLoginForm";

export const metadata = { title: "Spaceship", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SpaceshipLogin() {
  if (await getAdmin()) redirect("/spaceship");
  const setup = (await scalar("SELECT COUNT(*) FROM admins")) === 0;
  return (
    <div className="spaceship-theme grid min-h-screen place-items-center bg-[#0a0a0a] px-5 py-16">
      <div className="w-full max-w-[340px] rounded-lg border border-line bg-[#121212] p-5">
        <div className="mb-5 flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-md bg-[#f97316] text-[11px] font-bold text-white">YG</span>
          <h1 className="text-[15px] font-semibold text-ink">Spaceship</h1>
        </div>
        <AdminLoginForm setup={setup} />
      </div>
    </div>
  );
}
