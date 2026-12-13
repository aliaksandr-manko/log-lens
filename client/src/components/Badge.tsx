export function Badge({ level }: { level: string }) {
  return <span className={`badge ${level}`}>{level}</span>;
}
