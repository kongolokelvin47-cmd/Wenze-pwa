"use client";

export default function MiniLoader({
  texte = "Chargement...",
}: {
  texte?: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        justifyContent: "center",
        padding: 20,
        color: "#64748B",
        fontSize: 14,
      }}
    >
      <span className="spin" />
      {texte}
      <style jsx>{`
        .spin {
          width: 18px;
          height: 18px;
          border: 2px solid #e2e8f0;
          border-top-color: #f97316;
          border-radius: 50%;
          animation: sp 0.7s linear infinite;
        }
        @keyframes sp {
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </div>
  );
}
