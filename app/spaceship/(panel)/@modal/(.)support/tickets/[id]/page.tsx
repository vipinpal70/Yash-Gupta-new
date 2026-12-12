import DetailModal from "@/components/spaceship/DetailModal";
import SupportTicketPage from "../../../../support/tickets/[id]/page";

export const dynamic = "force-dynamic";

/** /spaceship/support/tickets/[id] opened from the tickets list: the same page, in a modal over the list. */
export default function SupportTicketModal(props: React.ComponentProps<typeof SupportTicketPage>) {
  return (
    <DetailModal>
      <SupportTicketPage {...props} />
    </DetailModal>
  );
}
