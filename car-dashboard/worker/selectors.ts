// Every Facebook selector and text pattern lives here. Role- and text-based
// only — never Facebook's obfuscated CSS classes. When Facebook changes a page,
// update this file (later phases add fixture tests that show what broke).

export const URLS = {
    login: "https://www.facebook.com/login",
    home: "https://www.facebook.com/",
    groupsJoins: "https://www.facebook.com/groups/joins/?nav_source=tab",
} as const;

// /groups/{slug} paths that are Facebook sections, not groups.
export const GROUP_RESERVED_SLUGS = new Set([
    "joins", "feed", "discover", "create", "notifications", "search", "your_groups", "explore", "browse", "category", "suggested", "invites", "pending", "manage", "insights",
]);

// Link texts on the "Your groups" page that are buttons, not group names.
export const GROUP_LINK_NOISE = /^(view group|ver grupo|перейти в группу|открыть группу|see all|ver todo|все)$/i;

// Session state: the c_user cookie is set only for a logged-in session.
export const LOGGED_IN_COOKIE = "c_user";

// Visible text that means Facebook wants the human (checked case-insensitively
// on the page body). Never automated, never bypassed: the job stops.
export const CHECKPOINT_TEXT: readonly RegExp[] = [
    /confirm (it'?s|that it'?s) you/i,
    /confirm your identity/i,
    /suspicious (login|activity)/i,
    /we (noticed|detected) unusual activity/i,
    /your account (has been|is) (locked|temporarily locked|suspended|restricted)/i,
    /enter the characters you see/i,
    /security check/i,
    /two-factor authentication required/i,
    /check your notifications on another device/i,
    /approve (this )?login from another device/i,
];

// The login form is shown: the session is logged out.
export const LOGIN_FORM = {
    email: { role: "textbox", name: /email|phone/i },
    password: { role: "textbox", name: /password/i },
    button: { role: "button", name: /^log in$/i },
} as const;
