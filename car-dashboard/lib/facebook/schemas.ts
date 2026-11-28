import { z } from "zod";
import { FB_COLORS, FB_CONDITIONS, FB_MAX_PHOTOS, FB_TITLE_STATUSES, FB_USER_SETTABLE_STATUSES, FB_DESCRIPTION_MAX_CHARS } from "@/lib/facebook/constants";
import { VIN_PATTERN, normalizeVin } from "@/lib/facebook/vin";

// zod schemas for every input of the Facebook module API.

export const vinSchema = z
    .string()
    .transform(normalizeVin)
    .pipe(z.string().regex(VIN_PATTERN, "VIN must be 17 letters and digits (no I, O or Q)"));

const optText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .optional();

const optInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable().optional();

export const carFieldsSchema = z.object({
    year: optInt(1900, 2100),
    make: optText(60),
    model: optText(80),
    trim: optText(80),
    body: optText(60),
    engine: optText(80),
    drivetrain: optText(60),
    fuel: optText(40),
    transmission: optText(60),
    price: optInt(0, 10_000_000),
    mileage: optInt(0, 3_000_000),
    zip: z
        .string()
        .trim()
        .regex(/^(\d{5})?$/, "ZIP must be 5 digits")
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .optional(),
    city: optText(80),
    condition: z.enum(FB_CONDITIONS).nullable().optional(),
    exteriorColor: z.enum(FB_COLORS).nullable().optional(),
    interiorColor: z.enum(FB_COLORS).nullable().optional(),
    titleStatus: z.enum(FB_TITLE_STATUSES).nullable().optional(),
    notes: optText(2000),
    description: optText(FB_DESCRIPTION_MAX_CHARS),
});

export const createCarSchema = carFieldsSchema.extend({ vin: vinSchema });

export const updateCarSchema = carFieldsSchema
    .extend({ status: z.enum(FB_USER_SETTABLE_STATUSES).optional() })
    .strict();

export const registerPhotoSchema = z.object({
    url: z.string().url(),
    width: z.number().int().min(0).max(20_000),
    height: z.number().int().min(0).max(20_000),
});

export const reorderPhotosSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(FB_MAX_PHOTOS),
});

export const descriptionRequestSchema = z.object({
    regenerate: z.boolean().default(false),
});

export const fromAuctionSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(50),
});

export const uploadClientPayloadSchema = z.object({ carId: z.string().min(1) });

export type CarFieldsInput = z.infer<typeof carFieldsSchema>;
export type CreateCarInput = z.infer<typeof createCarSchema>;
export type UpdateCarInput = z.infer<typeof updateCarSchema>;
