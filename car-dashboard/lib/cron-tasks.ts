import { z } from "zod";

// Tasks Vercel Cron runs on its own (app/api/cron/browser-task, schedule in
// vercel.json). Each runs as its user, in that user's browser context, with
// the same guardrails as a task started from /browser.
export type CronTask = {
    name: string;
    userEmail: string;
    task: string;
    proxies?: boolean;
    schema?: z.ZodType;
};

export const CRON_TASKS: CronTask[] = [
    {
        name: "demo-example",
        userEmail: "razmik.unanyan29@gmail.com",
        task: "Open example.com and return the page title and the first paragraph",
        schema: z.object({ title: z.string(), paragraph: z.string() }),
    },
];
