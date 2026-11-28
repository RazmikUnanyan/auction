import type { FbJob, Prisma } from "@prisma/client";
import type { JobProgress } from "@/lib/facebook/jobs";

export type HandlerContext = {
    job: FbJob;
    progress: (p: JobProgress) => Promise<void>;
};

export type HandlerResult = {
    message: string;
    result?: Prisma.InputJsonValue;
    screenshotUrl?: string | null;
};

// One handler per job type. A handler receives the job (ids only in payload)
// and reloads everything it needs from the DB.
export type Handler = (ctx: HandlerContext) => Promise<HandlerResult>;
