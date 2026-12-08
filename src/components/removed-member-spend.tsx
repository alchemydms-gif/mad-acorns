import {
  REMOVED_MEMBER_SPEND_HEADING,
  removedMemberSpendLine,
  type RemovedMemberSpendRow,
} from "@/lib/removed-member-spend";

export function RemovedMemberSpend({ rows }: { rows: RemovedMemberSpendRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={REMOVED_MEMBER_SPEND_HEADING}>
      <h2 className="text-[22px] font-semibold">{REMOVED_MEMBER_SPEND_HEADING}</h2>
      <ul className="flex flex-col gap-1 text-sm text-muted">
        {rows.map((row) => (
          <li key={row.id}>{removedMemberSpendLine(row)}</li>
        ))}
      </ul>
    </section>
  );
}
