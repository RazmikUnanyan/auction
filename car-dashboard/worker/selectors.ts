// Every Facebook selector and text pattern lives here. Role- and text-based
// only — never Facebook's obfuscated CSS classes. When Facebook changes a page,
// update this file (later phases add fixture tests that show what broke).

export const URLS = {
    login: "https://www.facebook.com/login",
    home: "https://www.facebook.com/",
    groupsJoins: "https://www.facebook.com/groups/joins/?nav_source=tab",
    vehicleCreate: "https://www.facebook.com/marketplace/create/vehicle",
    selling: "https://www.facebook.com/marketplace/you/selling",
    item: (id: string) => `https://www.facebook.com/marketplace/item/${id}/`,
    group: (fbId: string) => `https://www.facebook.com/groups/${encodeURIComponent(fbId)}/`,
} as const;

// ---- Marketplace "Vehicle for sale" form ----------------------------------
// Mirrors the extension (content-scripts/fb-fill.js): simple fields are
// <label><span>Label</span>…<input|textarea></label> without aria attributes;
// dropdowns are [role=combobox] whose text contains the label. Never use
// Facebook's generated ids or CSS classes.
export type FormStep = {
    step: string; // FbSelectorOverride.step key
    kind: "text" | "combo" | "checkbox" | "button";
    label: string; // visible label text (or button text)
    role: "textbox" | "combobox" | "checkbox" | "button";
    description: string; // for selector healing
};

const s = (step: string, kind: FormStep["kind"], label: string, role: FormStep["role"], description: string): FormStep => ({ step, kind, label, role, description });

export const VEHICLE_FORM = {
    vehicleType: s("vf.vehicleType", "combo", "Vehicle type", "combobox", "Vehicle type dropdown in the vehicle listing form"),
    year: s("vf.year", "combo", "Year", "combobox", "Year dropdown in the vehicle listing form"),
    make: s("vf.make", "combo", "Make", "combobox", "Make dropdown in the vehicle listing form"),
    model: s("vf.model", "text", "Model", "textbox", "Model text input in the vehicle listing form"),
    mileage: s("vf.mileage", "text", "Mileage", "textbox", "Mileage input in the vehicle listing form"),
    price: s("vf.price", "text", "Price", "textbox", "Price input in the vehicle listing form"),
    location: s("vf.location", "combo", "Location", "combobox", "Location search box in the vehicle listing form"),
    bodyStyle: s("vf.bodyStyle", "combo", "Body style", "combobox", "Body style dropdown"),
    exteriorColor: s("vf.exteriorColor", "combo", "Exterior color", "combobox", "Exterior color dropdown"),
    interiorColor: s("vf.interiorColor", "combo", "Interior color", "combobox", "Interior color dropdown"),
    vehicleCondition: s("vf.vehicleCondition", "combo", "Vehicle condition", "combobox", "Vehicle condition dropdown"),
    fuelType: s("vf.fuelType", "combo", "Fuel type", "combobox", "Fuel type dropdown"),
    transmission: s("vf.transmission", "combo", "Transmission", "combobox", "Transmission dropdown"),
    cleanTitle: s("vf.cleanTitle", "checkbox", "clean title", "checkbox", "Checkbox 'This vehicle has a clean title'"),
    description: s("vf.description", "text", "Description", "textbox", "Description text area in the vehicle listing form"),
    next: s("vf.next", "button", "Next", "button", "Next button at the bottom of the vehicle listing form"),
    publish: s("vf.publish", "button", "Publish", "button", "Publish button that submits the vehicle listing"),
} as const;

export const PHOTO_INPUT = 'input[type="file"][accept*="image"]';
export const DROPDOWN_OPTION = '[role="option"], [role="menuitem"]';

// After clicking Publish: texts that confirm Facebook took the listing.
export const PUBLISHED_TEXT: readonly RegExp[] = [/your listing is (now )?(live|published)/i, /listing (is )?pending/i, /we.?re reviewing your listing/i, /listed in marketplace/i];
// Texts that mean Facebook refused the listing (shown in the form).
export const PUBLISH_REFUSED_TEXT: readonly RegExp[] = [/you can.?t (list|sell)/i, /this listing (goes against|may violate)/i, /limit(ed)? (on|for) listings/i];

// ---- Group composer ----------------------------------------------------------
// The "Write something…" box at the top of a group opens a dialog with a
// contenteditable textbox and a Post button. English, Spanish and Russian UIs.
export const GROUP_COMPOSER = {
    openTexts: [/^write something/i, /^create a (public )?post/i, /^what'?s on your mind/i, /^escribe algo/i, /^crea una publicaci/i, /^напишите что-нибудь/i, /^создайте (общедоступную )?публикацию/i] as RegExp[],
    openStep: {
        step: "gp.composer",
        kind: "button",
        label: "Write something...",
        role: "button",
        description: "The 'Write something...' box at the top of a Facebook group that opens the post composer",
    } as FormStep,
};
export const GROUP_POST_BUTTON: readonly RegExp[] = [/^post$/i, /^publicar$/i, /^опубликовать$/i];
// After Post: the group holds the post for admin approval.
export const GROUP_PENDING_TEXT: readonly RegExp[] = [/pending/i, /admin(istrator)?s? (will )?(review|approv)/i, /submitted for approval/i, /pendiente/i, /на рассмотрении/i, /ожида\S* (одобрения|проверки)/i];

// ---- Own listing actions (marketplace_update) --------------------------------
export const LISTING_ACTIONS = {
    markSold: [/^mark as sold$/i, /^marcar como vendido$/i, /^отметить как проданн/i] as RegExp[],
    // Confirmation dialogs after "Mark as sold" (e.g. "Who bought it?" → skip).
    confirm: [/^mark as sold$/i, /^done$/i, /^skip$/i, /^not now$/i, /^listo$/i, /^omitir$/i, /^готово$/i, /^пропустить$/i] as RegExp[],
    sold: [/mark as available/i, /^sold$/i, /marcar como disponible/i, /продано/i] as RegExp[],
    more: [/^more( options)?$/i, /^see more options/i, /^más opciones$/i, /^ещё$/i] as RegExp[],
    delete: [/^delete( listing)?$/i, /^eliminar( publicación)?$/i, /^удалить( объявление)?$/i] as RegExp[],
    markSoldStep: {
        step: "mu.markSold",
        kind: "button",
        label: "Mark as sold",
        role: "button",
        description: "The 'Mark as sold' button on the seller's own Marketplace listing",
    } as FormStep,
};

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
