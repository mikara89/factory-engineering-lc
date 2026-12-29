import Fastify, { type FastifyInstance } from "fastify";
import type { SignIn, User } from "../../access/ports/sign-in.js";
import { ItemNotFound, NotAllowedNow } from "../../discovery/application/errors.js";
import type { ItemService } from "../../discovery/application/item-service.js";
import { addItemRoutes } from "./item-routes.js";

declare module "fastify" {
  interface FastifyRequest {
    /** The signed-in user. */
    user: User;
  }
}

export interface ApiParts {
  readonly items: ItemService;
  readonly signIn: SignIn;
  /** Without a certificate the API uses HTTP. */
  readonly certificate?: { readonly cert: Buffer; readonly key: Buffer } | undefined;
  /** Fails when the service cannot work. */
  readonly checkHealth: () => Promise<unknown>;
}

export function buildApi({ items, signIn, certificate, checkHealth }: ApiParts): FastifyInstance {
  const app = Fastify({
    https: certificate ?? null,
    bodyLimit: 128 * 1024,
    // Refuse unknown fields. Fastify removes them by default, and the user would not know.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });
  reportErrors(app);
  app.get("/health", async () => {
    await checkHealth();
    return { status: "ok" };
  });
  app.register(async (signedIn) => {
    requireSignIn(signedIn, signIn);
    addItemRoutes(signedIn, items);
  });
  return app;
}

function requireSignIn(app: FastifyInstance, signIn: SignIn): void {
  // The hook sets the user before a route runs.
  app.decorateRequest("user");
  app.addHook("onRequest", async (request, reply) => {
    const result = await signIn.check(request.headers.authorization);
    if (result.kind === "not-signed-in") {
      return reply.code(401).header("www-authenticate", "Bearer").send({ error: "sign in first" });
    }
    if (result.kind === "no-access") {
      return reply.code(403).send({ error: "this account or application has no access to Factory" });
    }
    request.user = result.user;
  });
}

function reportErrors(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "not found" }));
  app.setErrorHandler((error: Error, _request, reply) => {
    const status = statusCodeOf(error);
    if (status >= 500) {
      console.error(error);
      return reply.code(status).send({ error: "internal error" });
    }
    return reply.code(status).send({ error: error.message });
  });
}

function statusCodeOf(error: Error & { statusCode?: number }): number {
  if (error instanceof ItemNotFound) {
    return 404;
  }
  if (error instanceof NotAllowedNow) {
    return 409;
  }
  return error.statusCode ?? 500;
}
