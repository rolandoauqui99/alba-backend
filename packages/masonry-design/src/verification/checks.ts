import type {
  Citation,
  CheckStatus,
  VerificationCheck,
  VerificationReport,
} from "../contracts/models.js";
export const geometryReference: Citation = {
  code: "Geometry",
  edition: "1",
  clause: "physical-layout",
};
export function check(
  id: string,
  description: string,
  demand: number | null,
  capacity: number | null,
  status: CheckStatus,
  reference: Citation,
  message = "",
  caseId: string | null = null,
  mandatory = true,
): VerificationCheck {
  return {
    id,
    description,
    demand,
    capacity,
    ratio:
      demand !== null && capacity !== null && capacity > 0
        ? demand / capacity
        : null,
    status,
    mandatory,
    caseId,
    reference,
    message,
  };
}
export function maximum(
  id: string,
  description: string,
  demand: number,
  capacity: number,
  reference: Citation,
  caseId: string | null = null,
): VerificationCheck {
  return check(
    id,
    description,
    demand,
    capacity,
    demand <= capacity * (1 + 1e-10) ? "PASS" : "FAIL",
    reference,
    "",
    caseId,
  );
}
export function minimum(
  id: string,
  description: string,
  provided: number,
  required: number,
  reference: Citation,
  caseId: string | null = null,
): VerificationCheck {
  return check(
    id,
    description,
    required,
    provided,
    provided + 1e-10 * Math.max(Math.abs(provided), Math.abs(required)) >= required ? "PASS" : "FAIL",
    reference,
    "",
    caseId,
  );
}
export function summarize(
  checks: readonly VerificationCheck[],
): VerificationReport {
  const mandatory = checks.filter((c) => c.mandatory);
  const status = mandatory.some((c) => c.status === "FAIL")
    ? "REJECTED"
    : mandatory.some(
          (c) => c.status === "NOT_EVALUATED" || c.status === "UNSUPPORTED",
        )
      ? "INCOMPLETE"
      : "VERIFIED";
  const withRatio = mandatory
    .filter((c) => c.ratio !== null)
    .sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0));
  return { status, checks, governing: withRatio.slice(0, 3).map((c) => c.id) };
}
