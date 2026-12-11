import type { IncomingMessage, ServerResponse } from "http";
import { authenticateRequestHeader, checkRateLimit, type VerifiedFirebaseUser } from "./auth.js";

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, unknown>;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (payload: unknown) => void;
}

export function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Nexus-Dev-Debug, X-Nexus-Dev-Key"
  );
}

export function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  setSecurityHeaders(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: ApiRequest,
  maxBytes = Math.floor(4.25 * 1024 * 1024)
): Promise<T> {
  if (req.body && typeof req.body === "object") {
    return req.body as T;
  }
  if (typeof req.body === "string") {
    return JSON.parse(req.body) as T;
  }

  return new Promise<T>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request payload exceeds size limit (4.25 MiB)."));
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

function getClientIp(req: ApiRequest): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].trim();
  }
  return req.socket?.remoteAddress || "local";
}

export async function requireAuthenticatedUser(
  req: ApiRequest,
  res: ServerResponse
): Promise<VerifiedFirebaseUser | null> {
  const header =
    typeof req.headers.authorization === "string" ? req.headers.authorization.trim() : "";

  // Guest mode: sign-in is optional — rate-limit by client IP
  if (!header) {
    const guestKey = `guest:${getClientIp(req)}`;
    const rate = checkRateLimit(guestKey);
    if (!rate.allowed) {
      sendJson(res, 429, {
        error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.`,
      });
      return null;
    }
    return {
      uid: "guest",
      email: "",
      emailVerified: false,
    };
  }

  // Signed-in mode: strictly verify the Firebase RS256 ID token
  try {
    const user = await authenticateRequestHeader(header);
    const rate = checkRateLimit(user.uid);
    if (!rate.allowed) {
      sendJson(res, 429, {
        error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.`,
      });
      return null;
    }
    return user;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid authentication token.";
    sendJson(res, 401, { error: message });
    return null;
  }
}
