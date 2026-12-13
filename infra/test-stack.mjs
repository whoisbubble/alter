// Isolated production-mode startup with synthetic values and no provider egress.
// Neither billing nor sending a login code is part of this health probe.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { root, settings, cleanEnv } from "./production-fixtures.mjs";

const scratch = mkdtempSync(join(tmpdir(), "alter-stack-check-"));
const project = "alter-ci-" + randomUUID();
const fixture = join(scratch, "fixture.env");
const isolated = join(scratch, "isolated.yaml");
writeFileSync(
  fixture,
  Object.entries(settings)
    .map(([k, v]) => k + "=" + v)
    .join("\n"),
);
writeFileSync(
  isolated,
  `services:
  caddy:
    ports: !override ["127.0.0.1::8080"]
networks:
  api-out:
    internal: true
  worker-out:
    internal: true
`,
);
const docker = (args, verbose = false) =>
  execFileSync("docker", args, {
    cwd: root,
    env: cleanEnv,
    encoding: "utf8",
    stdio: verbose ? "inherit" : ["ignore", "pipe", "pipe"],
  })?.trim();
const compose = (args, verbose) => {
  const flags = [
    "-p",
    project,
    "--env-file",
    fixture,
    "-f",
    "compose.production.yaml",
    "-f",
    isolated,
    ...args,
  ];
  if (process.env.COMPOSE_BIN) {
    return execFileSync(process.env.COMPOSE_BIN, flags, {
      cwd: root,
      env: cleanEnv,
      encoding: "utf8",
      stdio: verbose ? "inherit" : ["ignore", "pipe", "pipe"],
    })?.trim();
  }
  return docker(["compose", ...flags], verbose);
};
function read(
  port,
  path,
  expected = 200,
  host = "bostoncrew.ru",
  method = "GET",
) {
  return new Promise((ok, fail) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        agent: false,
        timeout: 12000,
        headers: {
          host,
          "X-Real-IP": "192.0.2.15",
          Origin: "https://bostoncrew.ru",
          "X-Alter": "1",
        },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          if (res.statusCode !== expected)
            fail(
              new Error(
                path +
                  " returned " +
                  res.statusCode +
                  " (expected " +
                  expected +
                  ")",
              ),
            );
          else ok(body);
        });
      },
    );
    req.on("error", fail);
    req.on("timeout", () => req.destroy(new Error(path + " timed out")));
    req.end();
  });
}

let ownsResources = false;
try {
  const snapshot = JSON.parse(compose(["config", "--format", "json"]));
  assert.equal(snapshot.name, project);
  for (const kind of ["volumes", "networks"]) {
    for (const entry of Object.values(snapshot[kind])) {
      assert(!entry.external && entry.name.startsWith(project + "_"));
    }
  }
  for (const name of ["worker", "api", "web", "migrate", "postgres"]) {
    const svc = snapshot.services[name];
    assert(!svc.ports?.length);
    assert(
      Object.keys(svc.networks).every((n) => snapshot.networks[n].internal),
    );
  }
  const [http] = snapshot.services.caddy.ports;
  assert.equal(http.host_ip, "127.0.0.1");
  assert.equal(http.target, 8080);
  assert(!http.published);
  if (process.argv.includes("--check-only")) {
    console.log("Isolated stack configuration OK");
  } else {
    assert.equal(
      docker([
        "ps",
        "-aq",
        "--filter",
        "label=com.docker.compose.project=" + project,
      ]),
      "",
    );
    for (const kind of ["volume", "network"]) {
      assert.equal(
        docker([kind, "ls", "--filter", "name=" + project, "-q"]),
        "",
      );
    }
    ownsResources = true;
    compose(["up", "--build", "-d"], true);
    const caddy = compose(["ps", "-q", "caddy"]);
    assert(caddy);
    let status;
    for (let i = 0; i < 60; i++) {
      status = docker(["inspect", "-f", "{{.State.Health.Status}}", caddy]);
      if (status === "healthy" || status === "unhealthy") break;
      await sleep(2000);
    }
    assert.equal(status, "healthy");
    const address = compose(["port", "caddy", "8080"]);
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    const port = Number(address.split(":")[1]);
    const sql = "SELECT max(version_id) FROM goose_db_version WHERE is_applied";
    const version = compose([
      "exec",
      "-T",
      "postgres",
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "alter",
      "-Atc",
      sql,
    ]);
    const expected = Math.max(
      ...readdirSync(join(root, "backend/db/migrations"))
        .filter((f) => /^\d+_.*\.sql$/.test(f))
        .map((f) => Number(f.split("_")[0])),
    );
    assert.equal(Number(version), expected);

    // Check DATABASE ownership and archive compatibility using the disposable
    // stack only. Do not copy data to the runner or write an unencrypted dump.
    const restored = compose([
      "exec",
      "-T",
      "postgres",
      "sh",
      "-ec",
      `set -o pipefail
createdb -U postgres -O alter_migrate alter_restore_check
pg_dump -U postgres -d alter -Fc --no-acl --no-owner | \\
  pg_restore -U postgres --role=alter_migrate --no-acl --no-owner \\
     --exit-on-error --single-transaction -d alter_restore_check
psql -X -U postgres -d alter_restore_check -At -v ON_ERROR_STOP=1 \\
  -c "${sql}" -c 'SELECT count(*) FROM research_sources'`,
    ]);
    const [backupVersion, researchCount] = restored.split(/\r?\n/).map(Number);
    assert.equal(backupVersion, expected);
    assert(researchCount > 0);

    await read(port, "/api/v1/healthz");
    await read(port, "/api/v1/readyz");
    await read(port, "/", 403, "other.invalid");
    await read(port, "/api/v1/auth/dev", 404, "bostoncrew.ru", "POST");
    await read(
      port,
      "/api/v1/orders/any/demo-confirm",
      404,
      "bostoncrew.ru",
      "POST",
    );
    await read(port, "/webhooks/another", 404, "bostoncrew.ru", "POST");
    await read(port, "/api/v1/me", 401);
    const config = JSON.parse(await read(port, "/api/v1/config"));
    assert.equal(config.dev, false);
    assert.equal(config.email, true);
    assert.equal(config.platega, true);
    assert.equal(config.consent, "web-1");
    assert(config.externalVersion);
    assert(config.offer.amount > 0);
    assert(JSON.parse(await read(port, "/api/v1/research/sources")).length > 0);
    const page = await read(port, "/");
    assert(page.includes("https://bostoncrew.ru/"));
    const offer = await read(port, "/legal/offer");
    assert(offer.includes(settings.LEGAL_OPERATOR_NAME));
    await read(port, "/legal/terms");
    const ad = await read(port, "/2027/");
    assert(ad.includes("https://bostoncrew.ru/2027/"));
    await read(port, "/2027/app.js");
    await read(port, "/2027/ManropeCyr.woff2");
    const publicContent = page + offer + JSON.stringify(config);
    for (const name of [
      "EMAIL_CODE_KEY",
      "SMTP_PASSWORD",
      "PLATEGA_SECRET",
      "DEEPSEEK_API_KEY",
    ]) {
      assert(!publicContent.includes(settings[name]), "leaked " + name);
    }
    console.log(
      "Verified production host, migrations, database restore, public configuration, legal pages, campaign, disabled local routes",
    );
  }
} catch (err) {
  if (ownsResources) {
    compose(["ps", "--all"], true);
    compose(
      [
        "logs",
        "--no-color",
        "--tail",
        "30",
        "api",
        "worker",
        "web",
        "migrate",
        "caddy",
      ],
      true,
    );
  }
  throw err;
} finally {
  if (ownsResources) compose(["down", "--volumes"], true);
  rmSync(scratch, { recursive: true, force: true });
}
