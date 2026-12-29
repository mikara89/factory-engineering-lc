// Starts the complete Factory service for local development: one database, one API and several workers.
// This is not a deployment. See docs/decisions/0005-aspire-for-local-development.md.
import { createBuilder, type NodeAppResourcePromise, refExpr } from "./.aspire/modules/aspire.mjs";

const REPOSITORY = "..";
const SERVICE = "dist/entry/service/main.js";
const WORKERS = 2;
/** The development certificate covers this name. Browsers find it without a change to the computer. */
const ADDRESS = "https://factory.dev.localhost:7443";

const builder = await createBuilder();

const database = await builder
  .addPostgres("factory-db")
  .withImageTag("17-alpine")
  .withDataVolume({ name: "factory-aspire" });
const databaseUrl = await database.uriExpression();

/** The API and the workers use the same code. */
function addService(name: string, role: "api" | "worker"): NodeAppResourcePromise {
  return (
    builder
      .addNodeApp(name, REPOSITORY, SERVICE)
      .withNpm({ install: false })
      .withArgs([role])
      .withEnvironment("FACTORY_DATABASE_URL", databaseUrl)
      // A model setting in the terminal must not cause paid calls.
      .withEnvironment("FACTORY_ANALYST", "placeholder")
      // Aspire sets this to "true". Then telemetry libraries record the full text of model requests.
      .withEnvironment("OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT", "false")
      .waitFor(database)
  );
}

// Test sign-in only. Aspire generates the tokens and keeps them outside the repository.
const token = { minLength: 32, special: false };
const anaToken = await builder.addParameterWithGeneratedValue("ana-token", token, { secret: true, persist: true });
const benToken = await builder.addParameterWithGeneratedValue("ben-token", token, { secret: true, persist: true });

await addService("factory-api", "api")
  .withEnvironment("FACTORY_TEST_USERS", refExpr`ana:${anaToken},ben:${benToken}`)
  .withHttpsEndpoint({ port: Number(new URL(ADDRESS).port), env: "FACTORY_PORT" })
  .withHttpsDeveloperCertificate()
  .withHttpsCertificateConfiguration(async (context) => {
    const environment = await context.environment();
    await environment.set("FACTORY_TLS_CERT_FILE", await context.certificatePath());
    await environment.set("FACTORY_TLS_KEY_FILE", await context.keyPath());
  })
  .withUrl(ADDRESS, { displayText: "Factory API" })
  .withHttpHealthCheck({ path: "/health", endpointName: "https" });

for (let number = 1; number <= WORKERS; number++) {
  await addService(`factory-worker-${number}`, "worker");
}

await builder.build().run();
