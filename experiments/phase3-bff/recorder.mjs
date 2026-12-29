// Stands between the BFF and Factory. It records what reaches the API, and can lose an answer.
// With REQUIRE_JSON=1 it shows a possible new rule of Factory: each POST must have the content type JSON.
import { createServer, request as send } from "node:http";

export function startRecorder({ port, target }) {
  const seen = [];
  const control = { loseNextDecision: false, delayMs: 0 };
  const server = createServer((request, response) => {
    seen.push({ method: request.method, path: request.url, headers: request.headers });
    if (process.env.REQUIRE_JSON && request.method === "POST" && request.headers["content-type"] !== "application/json") {
      return response.writeHead(415).end("{}");
    }
    if (control.redirectTo) {
      return response.writeHead(302, { location: control.redirectTo }).end();
    }
    const forwarded = send(
      { host: "127.0.0.1", port: target, method: request.method, path: request.url, headers: request.headers },
      async (answer) => {
        if (control.loseNextDecision && request.url.endsWith("/decisions")) {
          control.loseNextDecision = false;
          answer.resume().on("end", () => request.socket.destroy());
          return;
        }
        if (control.delayMs) {
          await new Promise((resolve) => setTimeout(resolve, control.delayMs));
        }
        response.writeHead(answer.statusCode, answer.headers);
        answer.pipe(response);
      },
    );
    forwarded.on("error", () => response.destroy());
    request.pipe(forwarded);
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () =>
      resolve({
        seen,
        control,
        stop() {
          server.closeAllConnections();
          server.close();
        },
      }),
    ),
  );
}
