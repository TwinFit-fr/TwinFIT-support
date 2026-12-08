import { NhostClient } from "@nhost/react";
import { nhostUrl } from "./urls";

// A local stack on another port than 443 (NEXT_PUBLIC_NHOST_PORT) needs explicit service URLs:
// the client builds subdomain / region URLs without a port.
export const nhost = process.env.NEXT_PUBLIC_NHOST_PORT?.trim()
  ? new NhostClient({
      authUrl: nhostUrl("auth"),
      graphqlUrl: nhostUrl("graphql"),
      storageUrl: nhostUrl("storage"),
      functionsUrl: nhostUrl("functions"),
    })
  : new NhostClient({
      subdomain: process.env.NEXT_PUBLIC_NHOST_SUBDOMAIN ?? "build-placeholder",
      region: process.env.NEXT_PUBLIC_NHOST_REGION ?? "eu-central-1",
    });

export { hasAdminRole } from "./jwt";
