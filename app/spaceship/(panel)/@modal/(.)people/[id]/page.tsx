import DetailModal from "@/components/spaceship/DetailModal";
import PersonPage from "../../../people/[id]/page";

export const dynamic = "force-dynamic";

/** /spaceship/people/[id] opened from a list: the same page, in a modal over the list. */
export default function PersonModal(props: React.ComponentProps<typeof PersonPage>) {
  return (
    <DetailModal>
      <PersonPage {...props} />
    </DetailModal>
  );
}
