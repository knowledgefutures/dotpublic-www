import type { Context } from "hono";

export type Env = {
  ASSETS: Fetcher;
  DB: D1Database;
  FILES: R2Bucket;
  IMAGES: ImagesBinding;
  CF_VERSION: WorkerVersionMetadata;

  APP_URL: string;
  CANONICAL_URL: string;
  OIDC_ISSUER_URL: string;
  OIDC_CLIENT_ID: string;
  OIDC_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  UNDERLAY_URL: string;
  UNDERLAY_COLLECTION: string;
  UNDERLAY_API_KEY: string;
  /** A secret, optional: addresses promoted to admin on sign-in. */
  BOOTSTRAP_ADMIN_EMAILS?: string;
};

export type Role = "admin" | "editor" | "none";
export type User = { id: string; email: string; name: string; role: Role; personId: string | null };

export type AppEnv = { Bindings: Env; Variables: { user: User | null } };
export type AppContext = Context<AppEnv>;
