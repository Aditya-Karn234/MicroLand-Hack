/**
 * Getting a prescription into memory (CLAUDE.md §5.5): native camera / gallery on Android,
 * file upload on the web. Nothing is saved to the gallery or to disk by the app.
 */
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import { isNative } from "./nativeBridge";

export type PrescriptionContentType = "image/jpeg" | "image/png" | "application/pdf";

export interface PrescriptionFile {
  contentType: PrescriptionContentType;
  base64: string; // no data: prefix
  previewUrl: string | null; // data URL for images, shown next to the editable fields
  name: string;
}

export const MAX_BYTES = 10 * 1024 * 1024;
const MAX_EDGE = 2000; // plenty for reading print; keeps uploads small on mobile data

export class PrescriptionInputError extends Error {}

export async function captureWithCamera(): Promise<PrescriptionFile | null> {
  try {
    const photo = await Camera.getPhoto({
      resultType: CameraResultType.Base64,
      source: CameraSource.Prompt,
      quality: 85,
      width: MAX_EDGE,
      correctOrientation: true,
      saveToGallery: false,
      promptLabelHeader: "Prescription",
      promptLabelPhoto: "Choose from gallery",
      promptLabelPicture: "Take a photo",
      promptLabelCancel: "Cancel",
    });
    if (!photo.base64String) return null;
    const contentType: PrescriptionContentType = photo.format === "png" ? "image/png" : "image/jpeg";
    return {
      contentType,
      base64: photo.base64String,
      previewUrl: `data:${contentType};base64,${photo.base64String}`,
      name: `prescription.${photo.format ?? "jpg"}`,
    };
  } catch {
    return null; // cancelled
  }
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new PrescriptionInputError("We could not open this file."));
    r.readAsDataURL(blob);
  });
}

/** Downscale a photo in memory to a JPEG with the long edge <= 2000px. */
async function shrinkImage(file: File): Promise<string> {
  const url = await readAsDataUrl(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new PrescriptionInputError("This picture could not be opened."));
    img.src = url;
  });
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  if (scale === 1 && file.type === "image/jpeg") return url;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return url;
  ctx.fillStyle = "#fff"; // transparent PNGs -> white paper
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function fromFile(file: File): Promise<PrescriptionFile> {
  const type = file.type as PrescriptionContentType;
  if (!["image/jpeg", "image/png", "application/pdf"].includes(type)) {
    throw new PrescriptionInputError("Please choose a JPG or PNG photo, or a PDF.");
  }
  if (file.size > MAX_BYTES * 3) throw new PrescriptionInputError("This file is too big. Please use one under 10 MB.");
  if (type === "application/pdf") {
    if (file.size > MAX_BYTES) throw new PrescriptionInputError("This PDF is too big. Please use one under 10 MB.");
    const dataUrl = await readAsDataUrl(file);
    return { contentType: type, base64: dataUrl.split(",", 2)[1], previewUrl: null, name: file.name };
  }
  const dataUrl = await shrinkImage(file);
  const base64 = dataUrl.split(",", 2)[1];
  if (base64.length * 0.75 > MAX_BYTES) throw new PrescriptionInputError("This photo is too big. Please use one under 10 MB.");
  return { contentType: "image/jpeg", base64, previewUrl: dataUrl, name: file.name };
}

export const canUseCamera = isNative;
