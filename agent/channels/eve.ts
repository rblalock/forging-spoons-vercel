import { eveChannel } from "eve/channels/eve";
import { localDev, vercelOidc } from "eve/channels/auth";

export default eveChannel({
  auth: [
    // Accepts Vercel OIDC tokens from your Vercel deployments, CLI, and TUI.
    vercelOidc(),
    // Open on localhost for `eve dev` and the Forging Spoons TUI; ignored in production.
    localDev(),
  ],
});
