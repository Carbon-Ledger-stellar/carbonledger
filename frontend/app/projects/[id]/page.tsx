"use client";

import { useEffect, useRef, useState } from "react";
import { useProject, useRetirements, useCreditBatches } from "../../../lib/api";
import { formatTonnes } from "../../../lib/carbon-utils";
import { colors, statusBadge } from "../../../styles/design-system";
import OracleStatus from "../../../components/OracleStatus";
import OracleHistory from "../../../components/OracleHistory";
import ProjectMap from "../../../components/ProjectMap";
import ProjectOracleStatus from "../../../components/ProjectOracleStatus";
import Tooltip from "../../../components/Tooltip";
import ProvenanceTrail from "../../../components/ProvenanceTrail";
import LoadingSkeleton from "../../../components/LoadingSkeleton";
import { useWallet } from "../../../lib/wallet/WalletContext";
import { usePostLoginRedirect } from "../../../hooks/usePostLoginRedirect";
import Breadcrumb from "../../../components/Breadcrumb";

export default function ProjectDetailPage({ params }: { params: { id: string } }) {
  const { data: project, isLoading } = useProject(params.id);
  const { data: retirements } = useRetirements(50);
  const { data: creditBatches } = useCreditBatches(params.id);
  const { isConnected } = useWallet();

  // #1763 — capture ?redirectTo from the email link and restore it after connect
  usePostLoginRedirect({ isConnected });
  const [isNarrow, setIsNarrow] = useState(false);
  const galleryRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const [galleryIndex, setGalleryIndex] = useState(0);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const update = () => setIsNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const projectRetirements = (retirements ?? []).filter(r => r.projectId === params.id);

  if (isLoading) return (
    <div style={{ maxWidth: "1000px", margin: "0 auto", padding: "2.5rem 2rem" }}>
      {/* Header Skeleton */}
      <div style={{ marginBottom: "2rem" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div style={{ width: "100px", height: "14px", background: colors.neutral[100], borderRadius: "4px" }} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", width: "100%" }}>
              <div style={{ width: "40%", height: "32px", background: colors.neutral[100], borderRadius: "4px" }} />
              <div style={{ width: "60%", height: "16px", background: colors.neutral[100], borderRadius: "4px" }} />
            </div>
            <div style={{ width: "80px", height: "24px", background: colors.neutral[100], borderRadius: "9999px" }} />
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "2rem" }}>
        {/* Left column */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
          {/* Stats Skeleton */}
          <div style={{
            background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
            borderRadius: "0.75rem", padding: "1.5rem",
          }}>
            <div style={{ width: "120px", height: "16px", background: colors.neutral[100], borderRadius: "4px", marginBottom: "1rem" }} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: "1rem" }}>
              {[1, 2, 3, 4].map(i => (
                <div key={i}>
                  <div style={{ width: "60px", height: "10px", background: colors.neutral[100], borderRadius: "4px", marginBottom: "0.4rem" }} />
                  <div style={{ width: "80px", height: "24px", background: colors.neutral[100], borderRadius: "4px" }} />
                </div>
              ))}
            </div>
          </div>

          {/* Provenance Skeleton */}
          <div style={{
            background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
            borderRadius: "0.75rem", padding: "1.5rem",
          }}>
            <div style={{ width: "120px", height: "16px", background: colors.neutral[100], borderRadius: "4px", marginBottom: "1.5rem" }} />
            <LoadingSkeleton variant="ProvenanceTrail" count={1} />
          </div>
        </div>

        {/* Right column */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
          <div style={{
            background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
            borderRadius: "0.75rem", padding: "1.5rem",
          }}>
            <div style={{ width: "150px", height: "16px", background: colors.neutral[100], borderRadius: "4px", marginBottom: "1rem" }} />
            <div style={{ width: "100%", height: "40px", background: colors.neutral[100], borderRadius: "4px" }} />
          </div>
          <div style={{ width: "100%", height: "48px", background: colors.neutral[100], borderRadius: "8px" }} />
        </div>
      </div>
    </div>
  );

  if (!project) {
    useEffect(() => {
      document.title = 'Project Not Found | CarbonLedger';
    }, []);

    return (
      <div style={{ maxWidth: "800px", margin: "0 auto", padding: "2.5rem 2rem" }}>
        <div style={{
          background: colors.surface,
          border: `2px solid ${colors.suspended.border}`,
          borderRadius: "1rem",
          padding: "3rem 2rem",
          textAlign: "center",
          boxShadow: "0 4px 6px rgb(0 0 0 / 0.1)",
        }}>
          {/* Error Icon */}
          <div style={{ fontSize: "4rem", marginBottom: "1.5rem" }}>🔍</div>
          
          {/* Error Title */}
          <h1 style={{
            fontSize: "2rem",
            fontWeight: 800,
            color: colors.neutral[900],
            margin: "0 0 1rem",
          }}>
            Project Not Found
          </h1>
          
          {/* Error Message */}
          <p style={{
            fontSize: "1.125rem",
            color: colors.neutral[600],
            margin: "0 0 0.5rem",
            lineHeight: 1.6,
          }}>
            This project may have been rejected, deleted, or the URL may be incorrect.
          </p>
          
          {/* Additional Context */}
          <p style={{
            fontSize: "0.875rem",
            color: colors.neutral[500],
            margin: "0 0 2rem",
          }}>
            If you followed a shared audit link, the project might no longer be available.
          </p>
          
          {/* Action Links */}
          <div style={{
            display: "flex",
            gap: "1rem",
            justifyContent: "center",
            flexWrap: "wrap",
          }}>
            <a
              href="/audit"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.875rem 1.5rem",
                background: colors.primary[600],
                color: "#fff",
                borderRadius: "0.5rem",
                fontSize: "1rem",
                fontWeight: 700,
                textDecoration: "none",
                transition: "background 0.2s",
              }}
            >
              Browse the Audit Explorer
              <span>→</span>
            </a>
            <a
              href="/projects"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.875rem 1.5rem",
                background: colors.surface,
                color: colors.primary[700],
                border: `2px solid ${colors.primary[300]}`,
                borderRadius: "0.5rem",
                fontSize: "1rem",
                fontWeight: 700,
                textDecoration: "none",
                transition: "background 0.2s",
              }}
            >
              ← View All Projects
            </a>
          </div>
        </div>
        
        {/* Helper Text */}
        <p style={{
          textAlign: "center",
          fontSize: "0.875rem",
          color: colors.neutral[400],
          marginTop: "2rem",
        }}>
          Need help? Contact support or check the project URL and try again.
        </p>
      </div>
    );
  }

  const badge = statusBadge(project.status);
  const retiredPct = project.totalCreditsIssued > 0
    ? Math.round((project.totalCreditsRetired / project.totalCreditsIssued) * 100)
    : 0;

  const galleryImages: { src: string; alt: string }[] = [];
  if (project.metadataCid) {
    galleryImages.push({
      src: `https://gateway.pinata.cloud/ipfs/${project.metadataCid}`,
      alt: `${project.name} project document`,
    });
  }

  const goToGallery = (next: number) => {
    if (galleryImages.length === 0) return;
    const clamped = ((next % galleryImages.length) + galleryImages.length) % galleryImages.length;
    setGalleryIndex(clamped);
  };

  const handleGalleryKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      goToGallery(galleryIndex - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      goToGallery(galleryIndex + 1);
    }
  };

  const handleGalleryTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleGalleryTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const deltaX = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(deltaX) < 40) return;
    goToGallery(deltaX < 0 ? galleryIndex + 1 : galleryIndex - 1);
  };

  const provenanceEvents = [
    { type: "registered" as const, label: "Project Registered", timestamp: project.createdAt, detail: `${project.methodology} · ${project.country} · Score: ${project.methodologyScore}` },
    ...(project.status !== "Pending" ? [{ type: "verified" as const, label: "Project Verified", timestamp: project.createdAt, detail: "Independently verified by accredited verifier" }] : []),
    ...(project.totalCreditsIssued > 0 ? [{ type: "minted" as const, label: "Credits Issued", timestamp: project.createdAt, detail: `${formatTonnes(project.totalCreditsIssued)} issued with unique serial numbers` }] : []),
  ];

  return (
    <div style={{ maxWidth: "1000px", margin: "0 auto", padding: isNarrow ? "1.5rem 1rem" : "2.5rem 2rem", overflowX: "hidden", boxSizing: "border-box" }}>
      {/* Header */}
      <div style={{ marginBottom: "2rem" }}>
        <Breadcrumb
          items={[
            { label: "Home", href: "/" },
            { label: "Projects", href: "/projects" },
            { label: project.name },
          ]}
        />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginTop: "1rem" }}>
            <div>
              <h1 style={{ fontSize: "2rem", fontWeight: 800, color: colors.neutral[900], margin: "0 0 0.5rem" }}>
                {project.name}
              </h1>
              <p style={{ color: colors.neutral[500], margin: 0 }}>
                <Tooltip content="What is VCS? The Verified Carbon Standard (VCS) is the world&apos;s most widely used voluntary greenhouse gas (GHG) reduction program, setting rigorous rules under which verified carbon credits are issued.">
                  <span style={{ borderBottom: "1px dashed #cbd5e1", cursor: "help" }}>{project.methodology}</span>
                </Tooltip>
                {" · "}{project.projectType} · {project.country} ·{" "}
                <Tooltip content="Vintage Year: the year the emissions reductions represented by these credits were generated — think of it as the &quot;harvest year&quot; for the carbon benefit.">
                  <span style={{ borderBottom: "1px dashed #cbd5e1", cursor: "help" }}>{project.vintageYear} Vintage</span>
                </Tooltip>
                {" · Score "}{project.methodologyScore}/100
              </p>
            </div>
          <span style={{
            background: badge.bg, color: badge.text, border: `1px solid ${badge.border}`,
            borderRadius: "9999px", padding: "0.3rem 0.75rem", fontSize: "0.8rem", fontWeight: 700,
          }}>
            {project.status}
          </span>
        </div>
      </div>

      {/* Map */}
      {project.latitude && project.longitude && (
        <div style={{ marginBottom: "2rem" }}>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 700, color: colors.neutral[900], marginBottom: "1rem" }}>
            Project Location
          </h2>
          <ProjectMap latitude={project.latitude} longitude={project.longitude} projectName={project.name} />
        </div>
      )}

      {/* Gallery */}
      {galleryImages.length > 0 && (
        <div
          ref={galleryRef}
          role="region"
          aria-label="Project image gallery"
          tabIndex={0}
          onKeyDown={handleGalleryKeyDown}
          onTouchStart={handleGalleryTouchStart}
          onTouchEnd={handleGalleryTouchEnd}
          style={{
            marginBottom: "2rem",
            overflowX: "hidden",
            maxWidth: "100%",
            boxSizing: "border-box",
            outline: "none",
          }}
        >
          <div
            style={{
              position: "relative",
              width: "100%",
              maxWidth: "100%",
              borderRadius: "0.75rem",
              overflow: "hidden",
              border: `1px solid ${colors.neutral[200]}`,
              background: colors.neutral[50],
            }}
          >
            <img
              src={galleryImages[galleryIndex].src}
              alt={galleryImages[galleryIndex].alt}
              style={{
                display: "block",
                width: "100%",
                maxWidth: "100%",
                height: "auto",
                objectFit: "cover",
              }}
            />
            {galleryImages.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={() => goToGallery(galleryIndex - 1)}
                  style={{
                    position: "absolute", top: "50%", left: "0.5rem",
                    transform: "translateY(-50%)",
                    background: "rgba(0,0,0,0.5)", color: "#fff",
                    border: "none", borderRadius: "9999px",
                    width: "2rem", height: "2rem", cursor: "pointer",
                  }}
                >
                  ‹
                </button>
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={() => goToGallery(galleryIndex + 1)}
                  style={{
                    position: "absolute", top: "50%", right: "0.5rem",
                    transform: "translateY(-50%)",
                    background: "rgba(0,0,0,0.5)", color: "#fff",
                    border: "none", borderRadius: "9999px",
                    width: "2rem", height: "2rem", cursor: "pointer",
                  }}
                >
                  ›
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: isNarrow ? "1fr" : "2fr 1fr", gap: isNarrow ? "1rem" : "2rem" }}>
        {/* Left column */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem", minWidth: 0 }}>
          {/* Stats */}
          <div style={{
            background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
            borderRadius: "0.75rem", padding: "1.5rem",
          }}>
            <h2 style={{ fontSize: "1rem", fontWeight: 700, color: colors.neutral[800], margin: "0 0 1rem" }}>
              Credit Summary
            </h2>
            <div style={{ display: "grid", gridTemplateColumns: isNarrow ? "1fr 1fr" : "1fr 1fr 1fr 1fr", gap: "1rem" }}>
              {[
                { label: "Total Issued",   value: formatTonnes(project.totalCreditsIssued),   color: colors.primary[700] },
                { label: "Total Retired",  value: formatTonnes(project.totalCreditsRetired),  color: colors.neutral[700] },
                { label: "Retirement Rate", value: `${retiredPct}%`,                          color: retiredPct > 50 ? colors.primary[600] : colors.neutral[600] },
                { label: "Methodology Score", value: `${project.methodologyScore}/100`, color: project.methodologyScore >= 70 ? colors.primary[600] : colors.neutral[600] },
              ].map(({ label, value, color }) => (
                <div key={label}>
                  <p style={{ fontSize: "0.7rem", color: colors.neutral[400], margin: "0 0 0.2rem" }}>{label}</p>
                  <p style={{ fontSize: "1.25rem", fontWeight: 800, color, margin: 0 }}>{value}</p>
                </div>
              ))}
            </div>
            {/* Progress bar */}
            <div style={{ marginTop: "1rem" }}>
              <div style={{ background: colors.neutral[100], borderRadius: "9999px", height: "8px", overflow: "hidden" }}>
                <div style={{
                  background: colors.primary[500], height: "100%",
                  width: `${retiredPct}%`, borderRadius: "9999px",
                  transition: "width 0.5s",
                }} />
              </div>
              <p style={{ fontSize: "0.7rem", color: colors.neutral[400], margin: "0.3rem 0 0" }}>
                {retiredPct}% of issued credits have been{" "}
                <Tooltip content="Retirement is permanent: once a carbon credit is retired it is permanently removed from circulation and can never be bought, sold, or reused again.">
                  <span style={{ borderBottom: "1px dashed #cbd5e1", cursor: "help" }}>permanently retired</span>
                </Tooltip>
              </p>
            </div>
          </div>

          {/* Credit Batches */}
          {creditBatches && creditBatches.length > 0 && (
            <div style={{
              background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
              borderRadius: "0.75rem", padding: "1.5rem",
            }}>
              <h2 style={{ fontSize: "1rem", fontWeight: 700, color: colors.neutral[800], margin: "0 0 1rem" }}>
                Credit Batches
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {creditBatches.map(batch => (
                  <div key={batch.id} style={{
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                    padding: "0.75rem", background: colors.neutral[50], borderRadius: "0.5rem",
                  }}>
                    <div>
                      <p style={{ fontWeight: 600, fontSize: "0.875rem", color: colors.neutral[800], margin: 0 }}>
                        Batch {batch.batchId}
                      </p>
                      <p style={{ fontSize: "0.75rem", color: colors.neutral[500], margin: "0.1rem 0 0" }}>
                        Serial: {batch.serialStart} - {batch.serialEnd}
                      </p>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <p style={{ fontWeight: 700, color: colors.primary[700], margin: 0 }}>
                        {formatTonnes(batch.amount)}
                      </p>
                      <p style={{ fontSize: "0.75rem", color: colors.neutral[500], margin: "0.1rem 0 0" }}>
                        {batch.vintageYear}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Provenance */}
          <div style={{
            background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
            borderRadius: "0.75rem", padding: "1.5rem",
          }}>
            <h2 style={{ fontSize: "1rem", fontWeight: 700, color: colors.neutral[800], margin: "0 0 1.25rem" }}>
              Audit Trail
            </h2>
            <ProvenanceTrail events={provenanceEvents} />
          </div>

          {/* Recent retirements */}
          {projectRetirements.length > 0 && (
            <div style={{
              background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
              borderRadius: "0.75rem", padding: "1.5rem",
            }}>
              <h2 style={{ fontSize: "1rem", fontWeight: 700, color: colors.neutral[800], margin: "0 0 1rem" }}>
                Recent Retirements
              </h2>
              {projectRetirements.slice(0, 5).map(r => (
                <div key={r.retirementId} style={{
                  display: "flex", justifyContent: "space-between", alignItems: "center",
                  padding: "0.75rem 0", borderBottom: `1px solid ${colors.neutral[100]}`,
                }}>
                  <div>
                    <p style={{ fontWeight: 600, fontSize: "0.875rem", color: colors.neutral[800], margin: 0 }}>{r.beneficiary}</p>
                    <p style={{ fontSize: "0.75rem", color: colors.neutral[400], margin: "0.1rem 0 0" }}>{r.retirementReason}</p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <p style={{ fontWeight: 700, color: colors.primary[700], margin: 0 }}>{formatTonnes(r.amount)}</p>
                    <a href={`/retire/${r.retirementId}`} style={{ fontSize: "0.75rem", color: colors.primary[600] }}>
                      Certificate →
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right column */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem", minWidth: 0 }}>
          {/* Oracle Monitoring */}
          <div style={{
            background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
            borderRadius: "0.75rem", padding: "1.5rem",
          }}>
            <h2 style={{ fontSize: "1rem", fontWeight: 700, color: colors.neutral[800], margin: "0 0 1rem" }}>
              Oracle Monitoring
            </h2>
            <ProjectOracleStatus projectId={project.projectId} />
            <div style={{ marginTop: "1.5rem" }}>
              <h3 style={{ fontSize: "0.875rem", fontWeight: 600, color: colors.neutral[700], margin: "0 0 0.75rem" }}>
                Monitoring History
              </h3>
              <OracleHistory projectId={project.projectId} />
            </div>
          </div>

          {/* IPFS docs */}
          {project.metadataCid && (
            <div style={{
              background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
              borderRadius: "0.75rem", padding: "1.25rem",
            }}>
              <h3 style={{ fontSize: "0.875rem", fontWeight: 700, color: colors.neutral[800], margin: "0 0 0.75rem" }}>
                Project Documents
              </h3>
              <a
                href={`https://gateway.pinata.cloud/ipfs/${project.metadataCid}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "flex", alignItems: "center", gap: "0.5rem",
                  fontSize: "0.8rem", color: colors.primary[600], textDecoration: "none",
                }}
              >
                <span>📄</span> View on IPFS →
              </a>
            </div>
          )}

          <a href={`/marketplace?project=${project.projectId}`} style={{
            display: "block",
            background: colors.primary[600], color: "#fff",
            borderRadius: "0.5rem", padding: "0.875rem",
            fontSize: "0.9rem", fontWeight: 700, textDecoration: "none", textAlign: "center",
          }}>
            Buy Credits from This Project
          </a>
        </div>
      </div>
    </div>
  );
}
