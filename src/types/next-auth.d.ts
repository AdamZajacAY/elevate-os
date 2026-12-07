import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    /** `authTime` — chwila zalogowania (ms), do unieważniania sesji po zmianie hasła. */
    user: { id: string; role: string; authTime?: number } & DefaultSession["user"];
  }
  interface User {
    role?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: string;
    /** Chwila zalogowania (ms). Stała przez całe życie sesji — `iat` zmienia się przy odświeżeniu tokenu. */
    authTime?: number;
  }
}
