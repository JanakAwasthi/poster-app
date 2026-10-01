import type { RealtimeChannel, RealtimeChannelOptions } from "@supabase/supabase-js";

import { supabase } from "@app/lib/supabase/client";

let sequence = 0;

/**
 * A channel on a topic unique to this call.
 *
 * `supabase.channel(topic)` reuses any existing channel with the same topic,
 * and `.on("postgres_changes", …)` throws once that channel is joined —
 * the "cannot add … after `subscribe()`" crash that fires whenever an effect
 * re-runs while the previous subscription's async leave is still in flight.
 * postgres topics carry no server-side meaning (the `.on()` filters select the
 * rows), so a per-call suffix guarantees a fresh, never-joined channel for
 * every live subscription — one per mounted instance, no shared state.
 */
export function freshChannel(
  topic: string,
  params?: RealtimeChannelOptions,
): RealtimeChannel {
  sequence += 1;
  const unique = `${topic}:${sequence}`;
  return params === undefined
    ? supabase.channel(unique)
    : supabase.channel(unique, params);
}

/**
 * A channel on a DETERMINISTIC topic — presence rooms must carry the exact
 * topic both peers join, so this one cannot take a per-call suffix. Waits
 * until any previous subscription on the topic has fully closed: its async
 * leave keeps the channel in the client registry, where `supabase.channel()`
 * would hand it back joined (`.on("presence", …)` would throw) or its
 * pending leave-ack would kill the fresh join. Registry entry disappears
 * precisely when the close has been processed, which is the signal we need.
 */
export async function sharedChannel(
  topic: string,
  params?: RealtimeChannelOptions,
): Promise<RealtimeChannel> {
  const full = `realtime:${topic}`;
  // A live socket settles the leave in milliseconds; a dead one times out at
  // 10s — 15s covers both before the stale-entry fallback below.
  for (let waited = 0; waited < 150; waited += 1) {
    if (!supabase.getChannels().some((channel) => channel.topic === full)) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const stale = supabase.getChannels().find((channel) => channel.topic === full);
  if (stale) {
    // A zombie whose leave never settled (socket gone): drop it from the
    // registry so we can join fresh — its wire state cannot recover anyway.
    forgetChannel(stale);
  }
  return params === undefined
    ? supabase.channel(topic)
    : supabase.channel(topic, params);
}

/**
 * Evict a channel from the client registry without touching the wire — for
 * channels that were created but never subscribed, so a later subscription
 * on the same topic does not wait out a leave that was never sent.
 */
export function forgetChannel(channel: RealtimeChannel): void {
  const channels = supabase.getChannels();
  const at = channels.indexOf(channel);
  if (at >= 0) channels.splice(at, 1);
}
