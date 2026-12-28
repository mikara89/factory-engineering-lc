import Fastify, { type FastifyInstance } from "fastify";
import { requirementsDocument } from "../discovery/views.js";
import { Conflict, type Items, NotFound } from "./items.js";
import type { SignIn } from "./sign-in.js";

declare module "fastify" {
  interface FastifyRequest {
    user: string;
  }
}

// PostgreSQL cannot save the character U+0000.
const text = (maxLength: number) => ({ type: "string", maxLength, pattern: "^[^\\u0000]*$" });
const UUID = "^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$";
const params = { type: "object", properties: { id: { type: "string", pattern: UUID } } };
const requestBody = {
  type: "object",
  additionalProperties: false,
  required: ["request"],
  properties: { request: { allOf: [text(20_000), { pattern: "\\S" }] } },
};
const decisionBody = {
  type: "object",
  additionalProperties: false,
  required: ["action", "version"],
  properties: {
    action: { enum: ["approve", "change", "decline"] },
    version: { type: "integer", minimum: 1 },
    comment: { ...text(5_000), default: "" },
  },
};
type ById = { Params: { id: string } };
type Decide = ById & { Body: { action: "approve" | "change" | "decline"; version: number; comment: string } };

export function buildApi(items: Items, signIn: SignIn, healthy: () => Promise<unknown>): FastifyInstance {
  // Refuse unknown fields. Fastify removes them by default, and the user would not know.
  const app = Fastify({
    bodyLimit: 128 * 1024,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    const status = error instanceof NotFound ? 404 : error instanceof Conflict ? 409 : (error.statusCode ?? 500);
    if (status >= 500) console.error(error);
    return reply.code(status).send({ error: status >= 500 ? "internal error" : error.message });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "not found" }));

  app.get("/health", async () => {
    await healthy();
    return { status: "ok" };
  });

  app.register(async (signedIn) => {
    signedIn.decorateRequest("user", "");
    signedIn.addHook("onRequest", async (request, reply) => {
      const user = await signIn(request.headers.authorization);
      if (user === undefined) return reply.code(401).send({ error: "sign in first" });
      request.user = user;
    });
    signedIn.post<{ Body: { request: string } }>("/items", { schema: { body: requestBody } }, async (request, reply) =>
      reply.code(202).send(await items.create(request.user, request.body.request.trim())),
    );
    signedIn.get("/items", (request) => items.list(request.user));
    signedIn.get<ById>("/items/:id", { schema: { params } }, (request) => items.view(request.user, request.params.id));
    signedIn.post<Decide>("/items/:id/decisions", { schema: { params, body: decisionBody } }, async (request, reply) =>
      reply.code(202).send(await items.decide(request.user, request.params.id, request.body)),
    );
    signedIn.post<ById>("/items/:id/cancel", { schema: { params } }, (request) =>
      items.cancel(request.user, request.params.id),
    );
    signedIn.post<ById>("/items/:id/retry", { schema: { params } }, async (request, reply) =>
      reply.code(202).send(await items.retry(request.user, request.params.id)),
    );
    signedIn.get<ById>("/items/:id/requirements", { schema: { params } }, async (request, reply) => {
      const { status, ...item } = await items.view(request.user, request.params.id);
      if (status !== "approved") throw new Conflict(`only approved requirements can be exported: ${status}`);
      return reply.type("text/markdown; charset=utf-8").send(requirementsDocument({ ...item, status }));
    });
  });
  return app;
}
