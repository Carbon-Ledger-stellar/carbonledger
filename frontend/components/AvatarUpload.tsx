"use client";

import { useEffect, useRef, useState } from "react";
import { colors } from "../styles/design-system";

/** Maximum avatar file size (2 MiB). */
export const AVATAR_MAX_SIZE_BYTES = 2 * 1024 * 1024;
/** Allowed avatar MIME types. */
export const AVATAR_ALLOWED_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** Human-readable list of allowed types, shown in the input label. */
export const AVATAR_ALLOWED_TYPES_LABEL = "PNG, JPG or WEBP";
/** Human-readable size limit, shown before submission. */
export const AVATAR_MAX_SIZE_LABEL = "2 MB";

const PREVIEW_SIZE = 192;

export interface AvatarUploadProps {
  /** Called with the cropped avatar as a PNG blob when the user confirms. */
  onUpload?: (file: File) => void | Promise<void>;
  /** Existing avatar URL, if any. */
  initialAvatarUrl?: string;
}

interface CropState {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

const DEFAULT_CROP: CropState = { zoom: 1, offsetX: 0, offsetY: 0 };

/**
 * Avatar picker with a live preview, crop/zoom controls and pre-submission
 * validation of file type and size.
 */
export default function AvatarUpload({ onUpload, initialAvatarUrl }: AvatarUploadProps) {
  const [sourceUrl, setSourceUrl] = useState<string | null>(initialAvatarUrl ?? null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [crop, setCrop] = useState<CropState>(DEFAULT_CROP);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setError(null);
    setUploaded(false);
    if (!file) return;

    if (!(AVATAR_ALLOWED_TYPES as readonly string[]).includes(file.type)) {
      setError(`Unsupported file type. Allowed types: ${AVATAR_ALLOWED_TYPES_LABEL}.`);
      e.target.value = "";
      return;
    }
    if (file.size > AVATAR_MAX_SIZE_BYTES) {
      setError(`File is too large. Maximum size is ${AVATAR_MAX_SIZE_LABEL}.`);
      e.target.value = "";
      return;
    }

    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setSourceUrl(url);
    setFileName(file.name);
    setCrop(DEFAULT_CROP);
  }

  function resetCrop() {
    setCrop(DEFAULT_CROP);
  }

  async function handleSubmit() {
    if (!sourceUrl || !imageRef.current) return;
    setSubmitting(true);
    setError(null);
    try {
      const blob = await renderCroppedBlob(imageRef.current, crop);
      const file = new File([blob], fileName ? fileName.replace(/\.[^.]+$/, "") + ".png" : "avatar.png", {
        type: "image/png",
      });
      await onUpload?.(file);
      setUploaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare avatar for upload.");
    } finally {
      setSubmitting(false);
    }
  }

  const imageTransform = `translate(${crop.offsetX}%, ${crop.offsetY}%) scale(${crop.zoom})`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <label
        htmlFor="avatar-upload-input"
        style={{ fontSize: "0.85rem", fontWeight: 600, color: colors.neutral[700] }}
      >
        Profile photo ({AVATAR_ALLOWED_TYPES_LABEL}, max {AVATAR_MAX_SIZE_LABEL})
      </label>
      <input
        id="avatar-upload-input"
        type="file"
        accept={AVATAR_ALLOWED_TYPES.join(",")}
        onChange={handleFileChange}
        aria-describedby="avatar-upload-hint"
        style={{ fontSize: "0.85rem" }}
      />
      <p id="avatar-upload-hint" style={{ margin: 0, fontSize: "0.75rem", color: colors.neutral[500] }}>
        Allowed file types: {AVATAR_ALLOWED_TYPES_LABEL}. Maximum file size: {AVATAR_MAX_SIZE_LABEL}.
      </p>

      {sourceUrl && (
        <div style={{ display: "flex", gap: "1rem", alignItems: "flex-start", flexWrap: "wrap" }}>
          <div
            style={{
              width: PREVIEW_SIZE,
              height: PREVIEW_SIZE,
              borderRadius: "50%",
              overflow: "hidden",
              border: `1px solid ${colors.neutral[200]}`,
              background: colors.neutral[100],
              flex: "0 0 auto",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imageRef}
              src={sourceUrl}
              alt="Avatar preview"
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                transform: imageTransform,
                transformOrigin: "center",
              }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", minWidth: 200 }}>
            <label style={{ fontSize: "0.8rem", color: colors.neutral[700] }}>
              Zoom
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={crop.zoom}
                onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))}
                style={{ width: "100%" }}
              />
            </label>
            <label style={{ fontSize: "0.8rem", color: colors.neutral[700] }}>
              Horizontal position
              <input
                type="range"
                min={-50}
                max={50}
                step={1}
                value={crop.offsetX}
                onChange={(e) => setCrop((c) => ({ ...c, offsetX: Number(e.target.value) }))}
                style={{ width: "100%" }}
              />
            </label>
            <label style={{ fontSize: "0.8rem", color: colors.neutral[700] }}>
              Vertical position
              <input
                type="range"
                min={-50}
                max={50}
                step={1}
                value={crop.offsetY}
                onChange={(e) => setCrop((c) => ({ ...c, offsetY: Number(e.target.value) }))}
                style={{ width: "100%" }}
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                onClick={resetCrop}
                style={{
                  padding: "0.4rem 0.75rem",
                  fontSize: "0.8rem",
                  border: `1px solid ${colors.neutral[300]}`,
                  borderRadius: "0.375rem",
                  background: colors.surface,
                  cursor: "pointer",
                }}
              >
                Reset crop
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                style={{
                  padding: "0.4rem 0.75rem",
                  fontSize: "0.8rem",
                  border: "none",
                  borderRadius: "0.375rem",
                  background: colors.primary?.[600] ?? colors.neutral[900],
                  color: "#fff",
                  cursor: submitting ? "not-allowed" : "pointer",
                }}
              >
                {submitting ? "Uploading…" : "Upload avatar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" style={{ margin: 0, fontSize: "0.8rem", color: "#b91c1c" }}>
          {error}
        </p>
      )}
      {uploaded && !error && (
        <p role="status" style={{ margin: 0, fontSize: "0.8rem", color: colors.neutral[600] }}>
          Avatar ready.
        </p>
      )}
    </div>
  );
}

/**
 * Renders the visible crop of the preview image into a square PNG blob.
 */
async function renderCroppedBlob(image: HTMLImageElement, crop: CropState): Promise<Blob> {
  const outputSize = 512;
  const canvas = document.createElement("canvas");
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported in this browser.");

  const naturalWidth = image.naturalWidth || outputSize;
  const naturalHeight = image.naturalHeight || outputSize;
  // Scale so the image covers the square preview, then apply zoom.
  const coverScale = Math.max(outputSize / naturalWidth, outputSize / naturalHeight) * crop.zoom;
  const drawWidth = naturalWidth * coverScale;
  const drawHeight = naturalHeight * coverScale;
  const offsetX = (outputSize - drawWidth) / 2 + (crop.offsetX / 100) * outputSize;
  const offsetY = (outputSize - drawHeight) / 2 + (crop.offsetY / 100) * outputSize;

  ctx.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not render avatar preview."));
    }, "image/png");
  });
}
