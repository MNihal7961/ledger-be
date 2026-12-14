export type AuthContext = {
  userId: string;
  sessionId: string;
};

export type BranchContext = {
  branchId: string;
  branchCode: string;
  companyId: string;
};

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      branchContext?: BranchContext;
    }
  }
}
