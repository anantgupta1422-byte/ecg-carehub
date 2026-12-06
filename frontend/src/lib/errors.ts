// Human-friendly message out of an ApiError body (FastAPI {detail: ...} shapes).
import { ApiError } from "@/lib/api";

export function apiErrorMessage(err: unknown, fallback = "Something went wrong — please try again"): string {
  if (err instanceof ApiError) {
    const detail = (err.body as { detail?: unknown } | null)?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      const first = detail[0] as { msg?: string } | undefined;
      if (first?.msg) return first.msg;
    }
    if (err.status === 401) return "Invalid email or password";
    if (err.status === 403) return "You do not have access to this record";
    if (err.status >= 500) return "The server hit an unexpected error — please retry";
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
