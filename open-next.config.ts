import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import kvIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";

// Free-plan cache setup (no R2: activating R2 requires a payment method,
// and the owner wants to stay completely free with no card on file).
//
// - Incremental cache: Workers KV (binding NEXT_INC_CACHE_KV, namespace
//   "submit-your-store-inc-cache"). KV is included in the Workers Free
//   plan: 100k reads/day, 1,000 writes/day, 1 GB storage. ISR pages and
//   unstable_cache data live here instead of re-rendering per request.
//   KV is eventually consistent (writes can take up to ~60s to be visible
//   globally), so a just-revalidated page may serve stale briefly.
//   Cache set() failures (e.g. daily write limit) are swallowed by the
//   adapter and only logged — pages re-render instead of erroring.
//   To protect the 1,000 writes/day budget, unstable_cache revalidate
//   intervals were raised (see src/lib/*); freshness is kept by tag
//   invalidation below.
// - Tag cache: D1 (binding NEXT_TAG_CACHE_D1, database
//   "submit-your-store-tag-cache", table `revalidations`). D1 is also in
//   the Free plan (5M rows read/day, 100k rows written/day, 5 GB), so
//   revalidateTag/revalidatePath from admin/listing routes work without
//   a payment method.
export default defineCloudflareConfig({
  incrementalCache: kvIncrementalCache,
  tagCache: d1NextTagCache,
});
