type Player = { id: number; name: string; skill: string; score: number };

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

export default async function Home() {
  let players: Player[] = [];
  let error = "";
  try {
    const res = await fetch(`${API}/api/players`, { cache: "no-store" });
    players = await res.json();
  } catch (e) {
    error = "Cannot reach backend";
  }
  return (
    <main>
      <h1>Skill War</h1>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      <ol>
        {players.map((p) => (
          <li key={p.id}>{p.name} · {p.skill} · {p.score}</li>
        ))}
      </ol>
    </main>
  );
}
