import type { JobType } from "@/lib/facebook/jobs";
import { NotAvailableError } from "../errors";
import { connectAccount } from "./connectAccount";
import { syncGroups } from "./syncGroups";
import { marketplacePublish } from "./marketplacePublish";
import type { Handler } from "./types";

const notYet: Handler = async () => {
    throw new NotAvailableError("This action arrives in a later update.");
};

// Exactly one handler per whitelisted job type. Phase 2 implements
// connect_account; the others land in phases 3-5.
export const HANDLERS: Record<JobType, Handler> = {
    connect_account: connectAccount,
    sync_groups: syncGroups,
    marketplace_publish: marketplacePublish,
    marketplace_update: notYet,
    group_post: notYet,
};
