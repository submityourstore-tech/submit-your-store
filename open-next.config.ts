import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

// R2 incremental cache: ISR pages and unstable_cache data (the Supabase
// businesses read is cached with a "businesses" tag) are stored in the
// NEXT_INC_CACHE_R2_BUCKET bucket instead of re-rendering on every request.
// The bucket must exist before deploy (see CLOUDFLARE_MIGRATION.md).
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
});
