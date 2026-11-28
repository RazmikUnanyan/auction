// Error classes the job runner understands. Only TransientError is retried.
// userMessage is what the UI shows (human-readable + next action); the raw
// message goes to FbJob.error only.

export class JobError extends Error {
    constructor(readonly userMessage: string, message?: string) {
        super(message ?? userMessage);
    }
}

// Timeout or network problem: retried up to 2 times with backoff.
export class TransientError extends JobError {}

// Checkpoint, 2FA, captcha or "suspicious activity": never retried, never bypassed.
export class CheckpointError extends JobError {
    constructor(message = "Facebook checkpoint detected") {
        super("Facebook asked to verify your account → open Settings and click “Open session to resolve”.", message);
    }
}

// The stored session is logged out.
export class NeedsLoginError extends JobError {
    constructor(message = "Facebook session is logged out") {
        super("Facebook logged you out → open Settings and click “Connect Facebook”.", message);
    }
}

// A navigation outside the allowlist: the job is aborted, never retried.
export class GuardViolationError extends JobError {
    constructor(url: string) {
        super("The bot stopped because Facebook led it to an unexpected page. Nothing else was done.", `URL guard blocked: ${url}`);
    }
}

export class NotAvailableError extends JobError {}

// The user cancelled the job while it ran; its status is already "cancelled".
export class CancelledError extends JobError {
    constructor() {
        super("Cancelled by you.");
    }
}
