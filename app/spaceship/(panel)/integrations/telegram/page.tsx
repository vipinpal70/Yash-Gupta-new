import { redirect } from "next/navigation";

/** The bots moved into their products' settings (video bot → Exclusive videos, community bot → 5X Traders). */
export default function TelegramBotsMoved() {
  redirect("/spaceship/videos/settings");
}
