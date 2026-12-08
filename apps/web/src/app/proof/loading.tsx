import { Header } from "@/components/chrome/Header";
import { TableSkeleton } from "@/components/skeleton/Skeletons";
import { PageBand } from "@/components/ui/PageBand";

export default function Loading() {
  return (
    <>
      <Header />
      <main id="main">
        <PageBand eyebrow="Proof, not promises" title={<>Every bet, on mainnet, <span className="before-word">in the open.</span></>} />
        <div className="page py-12">
          <TableSkeleton rows={8} />
        </div>
      </main>
    </>
  );
}
