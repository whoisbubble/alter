// No real .env, email, provider traffic, public listeners or certificate issuance.
// CI builds the edge image. Developers without Docker can set COMPOSE_BIN and CADDY_BIN.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cleanEnv, infra, root, settings } from "./production-fixtures.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const scratch = mkdtempSync(join(tmpdir(), "alter-edge-check-"));
const sandbox = join(scratch, "fixture.env");
const run = (binary, args) =>
  execFileSync(binary, args, {
    cwd: root,
    env: cleanEnv,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

function config(direct, inputs = settings) {
  writeFileSync(
    sandbox,
    Object.entries(inputs)
      .map(([k, v]) => k + "=" + v)
      .join("\n"),
  );
  const args = ["--env-file", sandbox, "-f", "compose.production.yaml"];
  if (direct) args.push("-f", "compose.https.yaml");
  args.push("config", "--format", "json");
  return JSON.parse(
    process.env.COMPOSE_BIN
      ? run(process.env.COMPOSE_BIN, args)
      : run("docker", ["compose", ...args]),
  );
}

function checkCompose(direct) {
  const { name, services, networks, volumes } = config(direct);
  assert.equal(name, "alter-production");
  const { api, caddy, web, worker } = services;
  for (const [service, value] of Object.entries(services)) {
    if (service !== "caddy") assert.equal(value.ports, undefined);
    const env = value.environment || {};
    const allowed =
      {
        api: ["EMAIL_CODE_KEY", "SMTP_PASSWORD", "PLATEGA_SECRET"],
        worker: ["DEEPSEEK_API_KEY"],
      }[service] || [];
    for (const key of [
      "EMAIL_CODE_KEY",
      "SMTP_PASSWORD",
      "PLATEGA_SECRET",
      "DEEPSEEK_API_KEY",
    ]) {
      assert.equal(env[key], allowed.includes(key) ? settings[key] : undefined);
      if (!allowed.includes(key))
        assert(!JSON.stringify(value).includes(settings[key]));
    }
    assert.equal(value.logging.driver, "local");
  }
  assert.equal(api.environment.ALTER_ROLE, "api");
  assert.equal(worker.environment.ALTER_ROLE, "worker");
  assert.equal(web.environment.CARD_DOMAIN, "bostoncrew.ru");
  for (const unit of [api, worker, web]) {
    assert.equal(unit.environment.APP_ENV, "production");
    assert.equal(unit.environment.PUBLIC_APP_URL, "https://bostoncrew.ru");
  }
  assert.equal(
    api.environment.PLATEGA_CALLBACK_URL,
    "https://bostoncrew.ru/webhooks/platega",
  );
  for (const unit of [api, worker]) {
    assert.equal(unit.environment.AI_PROVIDER, "deepseek");
    assert.equal(
      unit.depends_on.migrate.condition,
      "service_completed_successfully",
    );
    assert(Object.keys(unit.networks).some((n) => !networks[n].internal));
  }
  assert(networks.store.internal && networks.gateway.internal);
  assert.deepEqual(Object.keys(services.postgres.networks), ["store"]);
  assert(!caddy.networks.store && !web.networks.store);
  assert(
    Object.values(volumes).every((v) => v.name.startsWith("alter-production_")),
  );
  const exposed = caddy.ports.map((p) =>
    [p.host_ip || "*", String(p.published), p.target, p.protocol].join(":"),
  );
  assert.deepEqual(
    exposed.sort(),
    (direct
      ? ["*:80:80:tcp", "*:443:443:tcp", "*:443:443:udp"]
      : ["127.0.0.1:3300:8080:tcp"]
    ).sort(),
  );
  assert(caddy.command.at(-1).endsWith(direct ? ".production" : ".proxy"));
}

function caddyBinary() {
  if (process.env.CADDY_BIN) return resolve(process.env.CADDY_BIN);
  const image = "alter-edge-check:" + process.pid;
  execFileSync(
    "docker",
    ["build", "-f", "infra/Dockerfile.edge", "-t", image, "."],
    {
      cwd: root,
      env: cleanEnv,
      stdio: "inherit",
      windowsHide: true,
    },
  );
  const container = run("docker", [
    "create",
    "--network",
    "none",
    image,
  ]).trim();
  const bin = join(scratch, "caddy");
  try {
    run("docker", ["cp", container + ":/usr/bin/caddy", bin]);
    run("docker", [
      "cp",
      container + ":/srv/campaign/index.html",
      join(scratch, "campaign-check.html"),
    ]);
    assert(
      readFileSync(join(scratch, "campaign-check.html"), "utf8").includes(
        "bostoncrew.ru/2027/",
      ),
    );
    chmodSync(bin, 0o755);
  } finally {
    run("docker", ["rm", "-v", container]);
  }
  return bin;
}

async function start(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

function fakeServer(name) {
  return createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        name,
        path: req.url,
        proto: req.headers["x-forwarded-proto"],
        ip: req.headers["x-alter-client-ip"],
        method: req.method,
      }),
    );
  });
}
function hit(port, path, host = "bostoncrew.ru", ip = "192.0.2.31") {
  return new Promise((ok, fail) => {
    const headers = {
      host,
      "X-Alter-Client-IP": "192.0.2.45",
      "X-Forwarded-For": "192.0.2.99",
    };
    if (ip) headers["X-Real-IP"] = ip;
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        headers,
        method: path.startsWith("/webhooks/") ? "POST" : "GET",
        timeout: 3000,
        agent: false,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () =>
          ok({ status: res.statusCode, headers: res.headers, body }),
        );
      },
    );
    req.on("error", fail);
    req.on("timeout", () => req.destroy(new Error("loopback timeout")));
    req.end();
  });
}
async function proxyTest(binary) {
  const api = fakeServer("api");
  const web = fakeServer("web");
  const clientPort = createServer(),
    healthPort = createServer();
  const apiPort = await start(api),
    webPort = await start(web);
  const a = await start(clientPort),
    b = await start(healthPort);
  const read = (name) => readFileSync(join(infra, name), "utf8");
  const conf = read("Caddyfile.proxy")
    .replaceAll(":8080", ":" + a)
    .replace("servers :" + a, "servers 127.0.0.1:" + a)
    .replace(
      ":" + a + " {\n\timport alter",
      ":" + a + " {\n\tbind 127.0.0.1\n\timport alter",
    )
    .replace(
      "import alter.routes",
      read("alter.routes")
        .replaceAll("api:8080", "127.0.0.1:" + apiPort)
        .replaceAll("web:3000", "127.0.0.1:" + webPort)
        .replaceAll("127.0.0.1:8081", "127.0.0.1:" + b)
        .replaceAll(
          "/srv/campaign",
          '"' + join(infra, "campaign").replaceAll("\\", "/") + '"',
        ),
    );
  const config = join(scratch, "Caddyfile");
  writeFileSync(config, conf);
  clientPort.close();
  healthPort.close();
  assert(conf.includes(":" + a + " {\n\tbind 127.0.0.1"));
  const child = spawn(
    binary,
    ["run", "--config", config, "--adapter", "caddyfile"],
    {
      windowsHide: true,
      cwd: scratch,
      env: { ...cleanEnv, XDG_DATA_HOME: scratch, XDG_CONFIG_HOME: scratch },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  const done = once(child, "exit");
  let errors = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    errors += chunk;
  });
  try {
    let ready = false;
    for (let i = 0; i < 60 && !ready; ++i) {
      if (child.exitCode !== null) throw new Error(errors);
      try {
        ready = (await hit(b, "/readyz", "127.0.0.1")).status === 200;
      } catch {
        await sleep(100);
      }
    }
    assert(ready, errors);
    assert.equal((await hit(a, "/", "other.invalid")).status, 403);
    assert.equal((await hit(a, "/2027")).status, 308);
    const campaign = await hit(a, "/2027/");
    assert.equal(campaign.status, 200);
    assert(campaign.body.includes("https://bostoncrew.ru/2027/"));
    assert(
      campaign.headers["content-security-policy"].includes(
        "default-src 'none'",
      ),
    );
    for (const bad of [
      "/webhooks",
      "/webhooks/platega/",
      "/webhooks/telegram",
      "/webhooks/another",
      "/api/v1/auth/dev",
      "/api/v1/orders/any/demo-confirm",
    ]) {
      assert.equal((await hit(a, bad)).status, 404, bad);
    }
    for (const path of [
      "/api/v1/config",
      "/webhooks/platega",
      "/app",
      "/legal/offer",
      "/card",
    ]) {
      const expected =
        path.startsWith("/api/") || path.startsWith("/webhooks/");
      const response = await hit(a, path);
      assert.equal(response.status, 200, path);
      const data = JSON.parse(response.body);
      assert.equal(data.name, expected ? "api" : "web");
      assert.equal(data.path, path);
      assert.equal(data.proto, "https");
      assert.equal(data.ip, expected ? "192.0.2.31" : undefined);
      if (path === "/webhooks/platega") assert.equal(data.method, "POST");
    }
    const spoof = await hit(a, "/api/v1/config", "bostoncrew.ru", "");
    assert.equal(JSON.parse(spoof.body).ip, "127.0.0.1");
  } finally {
    child.kill();
    api.closeAllConnections();
    web.closeAllConnections();
    api.close();
    web.close();
    await done;
  }
}

try {
  assert.throws(
    () => config(false, {}),
    /Set|Approve|Generate|[Rr]equired|review/,
  );
  for (const key of [
    "LEGAL_OPERATOR_NAME",
    "EMAIL_CODE_KEY",
    "PLATEGA_SECRET",
    "SMTP_PASSWORD",
    "DEEPSEEK_API_KEY",
  ]) {
    assert.throws(
      () => config(false, { ...settings, [key]: "" }),
      new RegExp(key),
    );
  }
  checkCompose(false);
  checkCompose(true);
  console.log("Configuration OK: both ingress modes and secret boundaries");
  const caddy = caddyBinary();
  for (const file of ["Caddyfile.proxy", "Caddyfile.production"]) {
    execFileSync(
      caddy,
      ["validate", "--adapter", "caddyfile", "--config", join(infra, file)],
      {
        cwd: root,
        env: { ...cleanEnv, XDG_DATA_HOME: scratch, XDG_CONFIG_HOME: scratch },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  }
  await proxyTest(caddy);
  console.log(
    "Caddy OK: proxy and HTTPS validation, loopback IP, static assets and webhook isolation",
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
