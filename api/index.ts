import type { Express, Request, Response } from "express";
import { createApiApp } from "../src/apiApp";

let cachedApp: Express | null = null;

/**
 * Lazily initializes the Express API application for Vercel Serverless Functions
 * without opening a listening TCP port.
 */
export function getServerlessApp(): Express {
  if (!cachedApp) {
    cachedApp = createApiApp();
  }
  return cachedApp;
}

/**
 * Preserves the original `/api/...` subpath when Vercel's `/api/(.*)` rewrite passes
 * `__vercel_path=$1` to `/api`, without interfering with direct `/api/...` invocations.
 */
export function normalizeServerlessRequestUrl(rawUrl: string | undefined): string {
  const urlStr = rawUrl || "/api";
  const parsed = new URL(urlStr, "http://localhost");
  const capturedPath = parsed.searchParams.get("__vercel_path");

  if (capturedPath !== null) {
    parsed.searchParams.delete("__vercel_path");
    const cleanSubpath = capturedPath.replace(/^\/+/, "");
    const pathname =
      parsed.pathname === "/api" || parsed.pathname === "/api/" || parsed.pathname === "/"
        ? `/api/${cleanSubpath}`.replace(/\/+$/, "") || "/api"
        : parsed.pathname;
    const qs = parsed.searchParams.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }

  return urlStr;
}

export default function handler(req: Request, res: Response) {
  req.url = normalizeServerlessRequestUrl(req.url);
  const app = getServerlessApp();
  return app(req, res);
}
