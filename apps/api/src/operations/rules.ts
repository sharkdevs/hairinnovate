export function canChangeStatus(
  current: string,
  next: string,
  heldFrom: string | null,
) {
  if (current === "COMPLETED" || current === "CANCELLED" || current === next)
    return false;
  if (next === "CANCELLED" || next === "ON_HOLD") return true;
  if (current === "ON_HOLD") return next === heldFrom;
  return (
    (current === "RECEIVED" && next === "ASSESSMENT") ||
    (current === "APPROVED" && next === "IN_PROGRESS") ||
    (current === "IN_PROGRESS" && next === "QUALITY_CHECK")
  );
}
