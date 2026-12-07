import { SkeletonList } from "./components/SkeletonBoutique";

export default function Loading() {
  return (
    <div>
      <div style={{ padding: "16px 12px 0", fontWeight: 700 }}>
        Chargement des boutiques...
      </div>
      <SkeletonList />
    </div>
  );
}
