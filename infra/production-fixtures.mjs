// Synthetic values only. Keep both deployment checks independent of every real .env.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
export const infra = dirname(fileURLToPath(import.meta.url));
export const root = dirname(infra);
export const settings = {
  PRODUCTION_LAUNCH_APPROVED: "true",
  LEGAL_APPROVED: "true",
  AI_LIVE_ENABLED: "true",
  DEEPSEEK_API_KEY: "synthetic-worker-token-only-no-real-use",
  SMTP_HOST: "smtp.example.invalid",
  SMTP_USER: "local",
  SMTP_PASSWORD: "synthetic-mail",
  SMTP_FROM: "bot@example.invalid",
  EMAIL_CODE_KEY: "ca".repeat(32),
  PLATEGA_MERCHANT_ID: "2f1e86e7-2890-4beb-a971-0a26a7c055f3",
  PLATEGA_SECRET: "synthetic-payment-never-call-provider",
  PLATEGA_PAYMENT_METHOD: "2",
  SUPPORT_EMAIL: "help@example.invalid",
  LEGAL_OPERATOR_NAME: "Synthetic only",
  LEGAL_OPERATOR_INN: "0000000000",
  LEGAL_OPERATOR_CONTACT: "Example test contact",
};
export const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(path|home|userprofile|systemroot|temp|tmp|docker_host|docker_config|docker_context|docker_cert_path|docker_tls_verify)$/i.test(
      key,
    ),
  ),
);
