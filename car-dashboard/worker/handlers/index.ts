import type { JobType } from "@/lib/facebook/jobs";
import { connectAccount } from "./connectAccount";
import { syncGroups } from "./syncGroups";
import { marketplacePublish } from "./marketplacePublish";
import { marketplaceUpdate } from "./marketplaceUpdate";
import { groupPost } from "./groupPost";
import { findListings } from "./findListings";
import type { Handler } from "./types";

// Exactly one handler per whitelisted job type.
export const HANDLERS: Record<JobType, Handler> = {
    connect_account: connectAccount,
    sync_groups: syncGroups,
    marketplace_publish: marketplacePublish,
    marketplace_update: marketplaceUpdate,
    group_post: groupPost,
    find_listings: findListings,
};
