import { type Config, handle } from './handler.ts';

const env = Deno.env.toObject() as Config;
Deno.serve((req) => handle(req, env));
