import bcrypt from "bcrypt";
import { env } from "../config/env.ts";

export const hashPassword = (password: string): Promise<string> =>
  bcrypt.hash(password, env.bcryptSaltRounds);

export const verifyPassword = (
  password: string,
  passwordHash: string,
): Promise<boolean> => bcrypt.compare(password, passwordHash);

let dummyHash: Promise<string> | undefined;

// Used for unknown emails so response timing doesn't reveal which emails exist
export const verifyAgainstDummy = async (password: string): Promise<false> => {
  dummyHash ??= hashPassword("dummy-password-for-timing");
  await bcrypt.compare(password, await dummyHash);
  return false;
};
