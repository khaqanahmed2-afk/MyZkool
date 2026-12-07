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

export default function handler(req: Request, res: Response) {
  const app = getServerlessApp();
  return app(req, res);
}
