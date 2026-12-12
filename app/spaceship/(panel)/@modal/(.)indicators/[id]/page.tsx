import DetailModal from "@/components/spaceship/DetailModal";
import IndicatorRequestPage from "../../../indicators/[id]/page";

export const dynamic = "force-dynamic";

/** /spaceship/indicators/[id] opened from the requests list: the same page, in a modal over the list. */
export default function IndicatorRequestModal(props: React.ComponentProps<typeof IndicatorRequestPage>) {
  return (
    <DetailModal>
      <IndicatorRequestPage {...props} />
    </DetailModal>
  );
}
