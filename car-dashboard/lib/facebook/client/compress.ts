import { FB_PHOTO_JPEG_QUALITY, FB_PHOTO_MAX_EDGE } from "@/lib/facebook/constants";

// Browser-only: downsizes a photo to at most FB_PHOTO_MAX_EDGE on the long
// side and re-encodes it as JPEG before upload (EXIF orientation applied,
// metadata such as GPS dropped by the re-encode).
export async function compressPhoto(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    try {
        const scale = Math.min(1, FB_PHOTO_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
        const width = Math.round(bitmap.width * scale);
        const height = Math.round(bitmap.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is not available");
        ctx.drawImage(bitmap, 0, 0, width, height);
        const blob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the photo"))), "image/jpeg", FB_PHOTO_JPEG_QUALITY)
        );
        return { blob, width, height };
    } finally {
        bitmap.close();
    }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error("Could not read the photo"));
        reader.readAsDataURL(blob);
    });
}
