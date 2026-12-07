"use client";

export function SkeletonBoutique() {
  return (
    <div className="sk-card">
      <div className="sk-img" />
      <div className="sk-line" />
      <div className="sk-line small" />
      <style jsx>{`
        .sk-card {
          background: white;
          border-radius: 16px;
          padding: 12px;
          border: 1px solid #f1f5f9;
        }
        .sk-img,
        .sk-line {
          background: #e2e8f0;
          border-radius: 10px;
          animation: blink 1.2s infinite;
        }
        .sk-img {
          height: 130px;
          margin-bottom: 10px;
        }
        .sk-line {
          height: 14px;
          margin-bottom: 8px;
        }
        .sk-line.small {
          width: 60%;
        }
        @keyframes blink {
          0%,
          100% {
            opacity: 1;
          }
          50% {
            opacity: 0.5;
          }
        }
      `}</style>
    </div>
  );
}

export function SkeletonList() {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 12,
        padding: 12,
      }}
    >
      <SkeletonBoutique />
      <SkeletonBoutique />
      <SkeletonBoutique />
      <SkeletonBoutique />
    </div>
  );
}
