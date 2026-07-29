import { ConnectButton } from "@/components/ConnectButton";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-zinc-950 px-6 text-center text-white">
      <p className="text-sm font-medium uppercase tracking-[0.3em] text-emerald-400">
        Vaultra
      </p>
      <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-6xl">
        Lending infrastructure for collateralized borrowing.
      </h1>
      <p className="max-w-xl text-zinc-400">
        Connect a Sepolia wallet to explore protocol markets and positions.
      </p>
      <ConnectButton />
    </main>
  );
}
