import { readFileSync } from "node:fs";
import { createSecureContext } from "node:tls";
import { UserError } from "factory/discovery/domain/errors.js";

/** The API uses HTTPS with this certificate. Both parts are in PEM format. */
export interface Certificate {
  readonly cert: Buffer;
  readonly key: Buffer;
}

/** Undefined means HTTP. A mistake in the settings stops the start, so that nobody uses HTTP by accident. */
export function readCertificate(env: NodeJS.ProcessEnv): Certificate | undefined {
  const certFile = env.FACTORY_TLS_CERT_FILE;
  const keyFile = env.FACTORY_TLS_KEY_FILE;
  if (certFile === undefined && keyFile === undefined) {
    return undefined;
  }
  if (!certFile || !keyFile) {
    throw new UserError("set both FACTORY_TLS_CERT_FILE and FACTORY_TLS_KEY_FILE, or none of them");
  }
  try {
    const certificate = { cert: readFileSync(certFile), key: readFileSync(keyFile) };
    createSecureContext(certificate);
    return certificate;
  } catch (error) {
    throw new UserError(
      `cannot use FACTORY_TLS_CERT_FILE with FACTORY_TLS_KEY_FILE: ${error instanceof Error ? error.message : error}`,
    );
  }
}
