import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { bibliography } from "../apps/web/lib/bibliography.ts";
import { topics } from "../apps/web/lib/research.ts";
import { stats } from "../apps/web/lib/stats.ts";

const sources = JSON.parse(
  readFileSync(new URL("./seed/sources.json", import.meta.url), "utf8"),
);

test("Карточки ссылаются на проверенные работы и содержат ограничения", () => {
  assert.equal(new Set(stats.map((item) => item.id)).size, stats.length);
  for (const item of stats) {
    const source = sources.find((entry) => entry.id === item.id);
    assert.ok(source && bibliography[item.id], item.id);
    assert.equal(source.status, "verified");
    assert.equal(item.doi, source.doi);
    assert.equal(item.year, source.year);
    for (const key of ["group", "control", "sample", "limitation"]) {
      assert.ok(item[key].trim(), item.id + "." + key);
    }
  }
});

test("Доли в срок соответствуют численности групп в таблице 1, Study 2", () => {
  const item = stats.find((entry) => entry.id === "holiday");
  assert.equal(item.percent, Math.round((12 / 17) * 100));
  assert.equal(item.comparison, Math.round((6 / 19) * 100));
  assert.match(item.sample, /36/);
});

test("Доли завершивших курс совпадают с разделом 4.2.1 без округления до целых", () => {
  const item = stats.find((entry) => entry.id === "course");
  assert.equal(item.percent, 17.7);
  assert.equal(item.comparison, 13.8);
  assert.match(item.sample, /2\s?053/);
});

test("Темы первой новогодней цели соответствуют рисунку 1 и не сравнивают группы", () => {
  const source = sources.find((entry) => entry.id === "resolutions");
  assert.equal(source.status, "verified");
  assert.equal(source.doi, "10.1371/journal.pone.0234097");
  assert.equal(source.year, 2020);
  assert.match(bibliography[source.id].author, /Oscarsson/);
  assert.equal(topics[source.id], "Новогодние цели");
  assert.match(
    source.summary,
    /4% из 1\s?062 .*первая новогодняя цель.*работы или учёбы/,
  );
  assert.match(source.summary, /2% — друзей или семьи/);
  assert.match(source.summary, /1% — хобби/);
  assert.match(source.limitation, /сами записались/);
  assert.match(source.limitation, /округлены/);
  assert.equal(
    stats.some((item) => item.id === source.id),
    false,
  );
});
