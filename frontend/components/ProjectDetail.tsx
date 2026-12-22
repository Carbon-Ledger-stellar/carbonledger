"use client";

import { useCallback, useRef, useState } from "react";
import { colors } from "../styles/design-system";
import { Breadcrumb } from "./Breadcrumb";
import { EmptyState } from "./EmptyState";
import type { CreditBatch } from "../lib/api";

interface ProjectDetailProject {
  id: string;
  name: string;
  description?: string;
  images?: string[];
}

interface ProjectDetailProps {
  project: ProjectDetailProject;
  creditBatches?: CreditBatch[];
}

const SWIPE_THRESHOLD = 50;

/**
 * Project detail view: always shows the project's own info, plus its
 * credit batches — or an empty-state message when it has none.
 */
export function ProjectDetail({ project, creditBatches }: ProjectDetailProps) {
  const images = project.images ?? [];
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const galleryRef = useRef<HTMLDivElement | null>(null);

  const goTo = useCallback(
    (index: number) => {
      if (images.length === 0) return;
      const next = (index + images.length) % images.length;
      setActiveIndex(next);
    },
    [images.length]
  );

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const deltaX = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(deltaX) < SWIPE_THRESHOLD) return;
    goTo(deltaX < 0 ? activeIndex + 1 : activeIndex - 1);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(activeIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(activeIndex + 1);
    }
  };

  return (
    <div>
      <Breadcrumb />
      <h2 style={{ color: colors.neutral[900], margin: "0 0 0.25rem" }}>{project.name}</h2>
      {project.description && (
        <p style={{ color: colors.neutral[500], margin: "0 0 1.5rem" }}>{project.description}</p>
      )}

      {images.length > 0 && (
        <div
          ref={galleryRef}
          data-testid="project-image-gallery"
          role="region"
          aria-roledescription="carousel"
          aria-label={`${project.name} image gallery`}
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          style={{
            overflowX: "hidden",
            maxWidth: "100%",
            marginBottom: "1.5rem",
            borderRadius: "0.75rem",
            border: `1px solid ${colors.neutral[200]}`,
            background: colors.surface,
            outlineOffset: "2px",
          }}
        >
          <div
            style={{
              position: "relative",
              width: "100%",
              aspectRatio: "16 / 9",
              overflow: "hidden",
            }}
          >
            <img
              src={images[activeIndex]}
              alt={`${project.name} image ${activeIndex + 1} of ${images.length}`}
              draggable={false}
              style={{
                display: "block",
                width: "100%",
                height: "100%",
                maxWidth: "100%",
                objectFit: "cover",
                userSelect: "none",
              }}
            />
          </div>
          {images.length > 1 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.5rem",
                padding: "0.5rem 0.75rem",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                aria-label="Previous image"
                onClick={() => goTo(activeIndex - 1)}
                style={{
                  padding: "0.25rem 0.75rem",
                  borderRadius: "0.5rem",
                  border: `1px solid ${colors.neutral[200]}`,
                  background: colors.surface,
                  color: colors.neutral[900],
                  cursor: "pointer",
                }}
              >
                ‹
              </button>
              <span
                aria-live="polite"
                style={{ color: colors.neutral[500], fontSize: "0.875rem" }}
              >
                {activeIndex + 1} / {images.length}
              </span>
              <button
                type="button"
                aria-label="Next image"
                onClick={() => goTo(activeIndex + 1)}
                style={{
                  padding: "0.25rem 0.75rem",
                  borderRadius: "0.5rem",
                  border: `1px solid ${colors.neutral[200]}`,
                  background: colors.surface,
                  color: colors.neutral[900],
                  cursor: "pointer",
                }}
              >
                ›
              </button>
            </div>
          )}
        </div>
      )}

      {!creditBatches || creditBatches.length === 0 ? (
        <EmptyState
          illustration="portfolio"
          title="No credit batches available"
          description="This project has no issued credit batches yet. Browse the marketplace to find credits from other projects."
          actionLabel="Browse the marketplace"
          actionHref="/marketplace"
        />
      ) : (
        <div style={{ display: "grid", gap: "1rem" }}>
          {creditBatches.map((batch) => (
            <div
              key={batch.id}
              data-testid="credit-batch-card"
              style={{
                padding: "1.25rem",
                background: colors.surface,
                borderRadius: "0.75rem",
                border: `1px solid ${colors.neutral[200]}`,
              }}
            >
              <p style={{ color: colors.neutral[900], fontWeight: 700, margin: "0 0 0.25rem" }}>
                {batch.batchId}
              </p>
              <p style={{ color: colors.neutral[500], fontSize: "0.875rem", margin: 0 }}>
                {batch.vintageYear} · {batch.amount} tCO₂e · serials {batch.serialStart}–{batch.serialEnd}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
