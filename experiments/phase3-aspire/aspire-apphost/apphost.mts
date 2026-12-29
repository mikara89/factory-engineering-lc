// Describes the parts of the Factory service: one database, one API and several workers.
import {
  type ContainerResource,
  createBuilder,
  type DockerComposeServiceResource,
  type NodeAppResourcePromise,
  refExpr,
  type Service,
} from "./.aspire/modules/aspire.mjs";

const REPOSITORY = "../../..";
const SERVICE = "dist/entry/service/main.js";
const WORKERS = 2;

const builder = await createBuilder();
// The generated dashboard would be a second web page to protect. Local development has its own.
await builder.addDockerComposeEnvironment("compose").withDashboard({ enabled: false });

const database = await builder
  .addPostgres("factory-db")
  .withImageTag("17-alpine")
  .withDataVolume({ name: "factory-aspire-trial" })
  .publishAsDockerComposeService(restartAfterFailure);
const databaseUrl = await database.uriExpression();

async function restartAfterFailure(_resource: DockerComposeServiceResource, service: Service): Promise<void> {
  await service.restart.set("unless-stopped");
}

/** The API and the workers use the same code and the same image. */
function addService(name: string, role: "api" | "worker"): NodeAppResourcePromise {
  return builder
    .addNodeApp(name, REPOSITORY, SERVICE)
    .withNpm({ install: false })
    .withArgs([role])
    .withEnvironment("FACTORY_DATABASE_URL", databaseUrl)
    .withEnvironment("FACTORY_ANALYST", "placeholder")
    // Aspire sets this to "true". Then telemetry libraries record the full text of model requests.
    .withEnvironment("OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT", "false")
    .waitFor(database)
    .publishAsDockerFile(async (container: ContainerResource) => {
      await container.withDockerfile(REPOSITORY, { dockerfilePath: "experiments/phase3-aspire/Containerfile" });
      // The arguments of the Node.js app are not copied to the container.
      await container.withArgs([role]);
    })
    .publishAsDockerComposeService(async (resource, service) => {
      await restartAfterFailure(resource, service);
      // A running analysis can need 130 seconds to finish.
      await service.stopGracePeriod.set("150s");
    });
}

// Test sign-in only. Aspire generates the tokens and keeps them outside the repository.
const token = { minLength: 32, special: false };
const anaToken = await builder.addParameterWithGeneratedValue("ana-token", token, { secret: true, persist: true });
const benToken = await builder.addParameterWithGeneratedValue("ben-token", token, { secret: true, persist: true });

await addService("factory-api", "api")
  .withEnvironment("FACTORY_TEST_USERS", refExpr`ana:${anaToken},ben:${benToken}`)
  .withHttpEndpoint({ env: "FACTORY_PORT" })
  .withHttpHealthCheck({ path: "/health" });

for (let number = 1; number <= WORKERS; number++) {
  await addService(`factory-worker-${number}`, "worker");
}

await builder.build().run();
