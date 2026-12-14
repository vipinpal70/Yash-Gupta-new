/*
 * Mentorship programs: every word on /mentorship comes from here.
 * `href` is the booking or enquiry link of a program. While it's empty, the button opens a support
 * ticket with the "Mentorship" subject instead, so no button is ever a dead link.
 * `comingSoon: true` disables the button; remove it when the program opens.
 *
 * TODO(copy): the titles of the formats are final; the descriptions, tags and button texts are drafts
 * to replace with the approved copy, and the links are still missing.
 */

export type Program = { title: string; tag: string; description: string; cta: string; href: string; comingSoon?: boolean };
export type OneOnOneProgram = Omit<Program, "description"> & { online: string; offline: string };

export const mentorship = {
  title: { text: "Learn my system,", highlight: "directly from me." },
  description: "I teach Bitcoin and Gold exactly the way I trade them: trade mathematics, risk management and repeatable execution. Choose the format that suits how you learn.",
  marathon: {
    title: "Traders Marathon",
    tag: "Active",
    description: "My multi-timeframe system from start to finish. We take the maths, the risk and the execution in order, so each part builds on the last.",
    cta: "Visit Marathon",
    href: "https://tradersmarathon.thetradercircle.com",
  } as Program,
  circle: {
    title: "Traders Circle",
    tag: "Coming Soon",
    description: "Learn alongside other traders. We work through Bitcoin and Gold charts together and talk through the reasoning behind each decision.",
    cta: "Coming soon",
    href: "",
    comingSoon: true,
  } as Program,
  villa: {
    title: "Traders Villa",
    tag: "In person",
    description: "Learn face to face, away from your usual desk. We sit with the charts together and work on how you plan, size and manage a trade.",
    cta: "Ask about Villa",
    href: "",
  } as Program,
  oneOnOne: {
    title: "1-on-1",
    tag: "Private",
    online: "Just you and me on a call, working on your charts, your risk and your execution from wherever you are.",
    offline: "Just you and me in the same room, working on your charts, your risk and your execution side by side.",
    cta: "Ask about 1-on-1",
    href: "",
  } as OneOnOneProgram,
};
