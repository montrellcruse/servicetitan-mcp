import axios, { type AxiosError } from "axios";
import { redactSensitiveText } from "./audit.js";
import { isRecord } from "./json.js";

export type RequestPhase = "auth" | "resource" | "queue";
interface ErrorDetails {
  phase?: RequestPhase;
  code?: string;
  traceId?: string;
  retryAfterMs?: number;
  retryable?: boolean;
  outcomeUnknown?: boolean;
}

export class ServiceTitanApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly path: string,
    public readonly details: Readonly<ErrorDetails> = {},
  ) {
    super(message);
    this.name = "ServiceTitanApiError";
  }

  toJSON(): { status: number; message: string; path: string } & ErrorDetails {
    return { status: this.status, message: this.message, path: this.path, ...this.details };
  }
}

function serviceMessage(error: AxiosError): string {
  const data = error.response?.data;
  if (typeof data === "string" && data.trim()) return data;
  if (isRecord(data)) {
    if (data.errors && typeof data.errors === "object") {
      const details = Object.entries(data.errors).map(([field, reasons]) => {
        const text = Array.isArray(reasons) ? reasons.filter(item => typeof item === "string").join("; ") : String(reasons);
        return `${field}: ${text}`;
      }).join(" | ");
      if (details) return `${typeof data.title === "string" ? data.title : "Validation error"} — ${details}`;
    }
    if (typeof data.title === "string" && data.title.trim()) {
      return typeof data.detail === "string" ? `${data.title} — ${data.detail}` : data.title;
    }
    for (const field of ["message", "error_description", "error"]) {
      const value = data[field];
      if (typeof value === "string" && value.trim()) return value;
    }
  }
  return error.message || "Request failed";
}

export function asApiError(
  error: unknown,
  path: string,
  phase: RequestPhase,
  dispatchedMutation: boolean,
  secrets: readonly string[],
): ServiceTitanApiError {
  if (error instanceof ServiceTitanApiError) return error;
  const cancelled = (error instanceof Error && error.name === "AbortError") || axios.isCancel?.(error);
  const upstream = axios.isAxiosError(error) ? error : undefined;
  const status = upstream?.response?.status ?? 0;
  const data: unknown = upstream?.response?.data;
  const trace = isRecord(data) ? data.traceId : undefined;
  let message = error instanceof Error ? error.message : "Unknown request error";
  if (cancelled) message = "Request cancelled";
  else if (upstream) message = serviceMessage(upstream);

  // A dispatched write can commit before a timeout, cancellation or 5xx.
  const outcomeUnknown = dispatchedMutation && (status === 0 || status >= 500);
  const safeMessage = redactSensitiveText(message, secrets) + (outcomeUnknown
    ? " The write may have completed in ServiceTitan. Verify its result before retrying."
    : "");
  return new ServiceTitanApiError(status, safeMessage, path, {
    phase,
    code: cancelled ? "CANCELLED" : upstream?.code,
    traceId: typeof trace === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(trace) ? trace : undefined,
    retryable: !outcomeUnknown && !cancelled && (status === 429 || status >= 500 || status === 0),
    ...(outcomeUnknown ? { outcomeUnknown: true } : {}),
  });
}
