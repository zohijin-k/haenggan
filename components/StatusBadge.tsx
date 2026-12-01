import { STATUS_LABEL, type GroupStatus } from "@/lib/rules";

const STYLE: Record<GroupStatus, string> = {
  RECRUITING: "border-ink/30 text-ink",
  READING: "border-moss bg-moss text-white",
  FINISHED: "border-ink/20 bg-ink/5 text-ink/80",
};

export default function StatusBadge({ status }: { status: GroupStatus }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-sm ${STYLE[status]}`} data-status={status}>
      {STATUS_LABEL[status]}
    </span>
  );
}
