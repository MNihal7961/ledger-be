import type { Request, Response } from "express";
import * as pingService from "../services/ping.service.ts";

export const ping = (_req: Request, res: Response) => {
  res.json(pingService.getPing());
};
