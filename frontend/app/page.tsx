import { Header } from "@/components/Header";

export default function Home() {
  return (
    <div className="min-h-screen bg-zinc-950">
      <Header />
      <main className="flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center gap-6 px-6 text-center">
        <p className="text-sm font-medium uppercase tracking-[0.3em] text-emerald-400">
          Vaultra
        </p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-white sm:text-6xl">
          Lending infrastructure for collateralized borrowing.
        </h1>
        <p className="max-w-xl text-zinc-400">
          Connect a Sepolia wallet to explore protocol markets and positions.
        </p>
      </main>
    </div>
  );
}
