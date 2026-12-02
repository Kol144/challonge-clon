import { createHandler } from "./handler.mjs";

Deno.serve(createHandler({
  projectUrl: Deno.env.get("SUPABASE_URL")!,
  token: Deno.env.get("BRAWL_STARS_API_TOKEN"),
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  origin: "https://kol144.github.io",
}));
