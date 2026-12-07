"use client";

import { useEffect, useState } from "react";

export default function SplashScreen() {
  const [visible, setVisible] = useState(true);
  const [sortie, setSortie] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setSortie(true), 2000);
    const t2 = setTimeout(() => setVisible(false), 2500);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  if (!visible) return null;

  return (
    <div className={`splash ${sortie ? "splash-out" : ""}`}>
      <div className="splash-logo">
        <div className="logo-cercle">W</div>
        <h1>
          WENZE <span>WENZE</span>
        </h1>
        <p>BUSINESS • KINSHASA</p>
      </div>
      <div className="splash-bar">
        <div className="splash-fill" />
      </div>
      <style jsx>{`
        .splash {
          position: fixed;
          inset: 0;
          z-index: 9999;
          background: #0f172a;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 24px;
          transition: opacity 0.5s, transform 0.5s;
        }
        .splash-out {
          opacity: 0;
          transform: scale(1.05);
          pointer-events: none;
        }
        .splash-logo {
          text-align: center;
          animation: pop 0.7s ease;
        }
        .logo-cercle {
          width: 90px;
          height: 90px;
          margin: 0 auto 14px;
          background: #f97316;
          color: white;
          border-radius: 24px;
          font-size: 52px;
          font-weight: 900;
          display: flex;
          align-items: center;
          justify-content: center;
          animation: pulse 1.6s infinite;
          box-shadow: 0 10px 30px rgba(249, 115, 22, 0.4);
        }
        .splash-logo h1 {
          color: white;
          font-size: 32px;
          letter-spacing: 2px;
          margin: 0;
        }
        .splash-logo h1 span {
          color: #f97316;
        }
        .splash-logo p {
          color: #94a3b8;
          font-size: 11px;
          letter-spacing: 4px;
          margin: 6px 0 0;
        }
        .splash-bar {
          width: 140px;
          height: 4px;
          background: #1e293b;
          border-radius: 99px;
          overflow: hidden;
        }
        .splash-fill {
          height: 100%;
          width: 40%;
          background: #f97316;
          border-radius: 99px;
          animation: load 2s ease forwards;
        }
        @keyframes pop {
          from {
            opacity: 0;
            transform: scale(0.8);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
        @keyframes pulse {
          0%,
          100% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.07);
          }
        }
        @keyframes load {
          from {
            width: 0%;
          }
          to {
            width: 100%;
          }
        }
      `}</style>
    </div>
  );
        }
