import bcrypt from "bcrypt";
import { env } from "../config/env.ts";

export const hashPassword = (password: string): Promise<string> =>
  bcrypt.hash(password, env.bcryptSaltRounds);

export const verifyPassword = (
  password: string,
  passwordHash: string,
): Promise<boolean> => bcrypt.compare(password, passwordHash);

let dummyHash: Promise<string> | undefined;

// Compared against when the email doesn't exist, so a login takes the same time either way
// and response timing can't be used to discover registered emails.
export const verifyAgainstDummy = async (password: string): Promise<false> => {
  dummyHash ??= hashPassword("dummy-password-for-timing");
  await bcrypt.compare(password, await dummyHash);
  return false;
};
