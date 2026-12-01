import { createHandler } from "./handler.mjs";

Deno.serve(createHandler({
  projectUrl: Deno.env.get("SUPABASE_URL")!,
  token: Deno.env.get("BRAWL_STARS_API_TOKEN"),
  origin: "https://kol144.github.io",
}));
