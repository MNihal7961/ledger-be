import type { Request, Response } from "express";
import { getAuth } from "../middlewares/auth.middleware.ts";
import * as userService from "../services/user.service.ts";
import {
  createUserSchema,
  listUsersQuerySchema,
  setUserRolesSchema,
  updateUserSchema,
  userIdParamSchema,
} from "../validators/user.validator.ts";

export const listUsers = async (req: Request, res: Response) => {
  const query = listUsersQuerySchema.parse(req.query);
  res.json(await userService.listUsers(query));
};

export const getUser = async (req: Request, res: Response) => {
  const { userId } = userIdParamSchema.parse(req.params);
  res.json(await userService.getUser(userId));
};

export const createUser = async (req: Request, res: Response) => {
  const input = createUserSchema.parse(req.body ?? {});
  res.status(201).json(await userService.createUser(input));
};

export const updateUser = async (req: Request, res: Response) => {
  const { userId } = userIdParamSchema.parse(req.params);
  const input = updateUserSchema.parse(req.body ?? {});
  res.json(await userService.updateUser(getAuth(req).userId, userId, input));
};

export const setUserRoles = async (req: Request, res: Response) => {
  const { userId } = userIdParamSchema.parse(req.params);
  const { assignments } = setUserRolesSchema.parse(req.body ?? {});
  res.json(
    await userService.setUserRoles(getAuth(req).userId, userId, assignments),
  );
};
