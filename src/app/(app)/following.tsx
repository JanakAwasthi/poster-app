import { FollowList } from "@app/components/follow-list";

/**
 * Following list (spec §64) — pushed from the Following stat on either
 * profile surface; `?id=` is the profile whose follows are listed.
 */
export default function FollowingScreen() {
  return <FollowList direction="following" />;
}
