import DetailModal from "@/components/spaceship/DetailModal";
import VideoMemberPage from "../../../../videos/members/[id]/page";

export const dynamic = "force-dynamic";

/** /spaceship/videos/members/[id] opened from a list: the same page, in a modal over the list. */
export default function VideoMemberModal(props: React.ComponentProps<typeof VideoMemberPage>) {
  return (
    <DetailModal>
      <VideoMemberPage {...props} />
    </DetailModal>
  );
}
