import { FollowList } from "@app/components/follow-list";

/**
 * Followers list (spec §64) — pushed from the Followers stat on either
 * profile surface; `?id=` is the profile whose followers are listed.
 */
export default function FollowersScreen() {
  return <FollowList direction="followers" />;
}
