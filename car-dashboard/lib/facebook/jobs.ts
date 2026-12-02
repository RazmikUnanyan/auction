import { z } from "zod";

// The whitelist of bot actions (FbJob.type) and their payloads. A payload
// carries ids only; the bot reloads everything from the DB. Shared by the app
// (creating jobs) and the bot (lib/facebook/bot: validating and executing them
// in the user's cloud browser). Logging in isn't a job: the user does it
// themselves in the cloud browser (lib/facebook/cloudConnect.ts).

export const JOB_TYPES = ["marketplace_publish", "marketplace_update", "group_post", "sync_groups", "find_listings"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "rejected", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = ["queued", "running"];

// Triggered by a user click: must carry requestedByUserId + requestedAt.
export const USER_TRIGGERED: ReadonlySet<JobType> = new Set(["marketplace_publish", "marketplace_update", "sync_groups"]);

const id = z.string().min(1).max(64);

export const PAYLOAD_SCHEMAS = {
    marketplace_publish: z.object({ carId: id }).strict(),
    marketplace_update: z.object({ carId: id, action: z.enum(["mark_sold", "delete"]) }).strict(),
    group_post: z.object({ carId: id, groupId: id }).strict(),
    sync_groups: z.object({}).strict(),
    // Read-only: reads "Your listings" and saves listing links on cars that have none.
    find_listings: z.object({}).strict(),
} satisfies Record<JobType, z.ZodType>;

export type JobPayload<T extends JobType> = z.infer<(typeof PAYLOAD_SCHEMAS)[T]>;

export function isJobType(value: string): value is JobType {
    return (JOB_TYPES as readonly string[]).includes(value);
}

export type JobProgress = {
    step: string;
    percent: number;
    message: string;
    screenshotUrl?: string | null;
};
