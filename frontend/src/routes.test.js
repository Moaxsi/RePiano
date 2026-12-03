import test from "node:test";
import assert from "node:assert/strict";
import { parseRoute } from "./routes.js";

test("existing piano links retain their repertoire and editor destinations", () => {
  assert.deepEqual(parseRoute("covers/42/editar"), {instrument: "piano", stage: "compose", category: "covers", songId: "42", duplicate: false});
  assert.equal(parseRoute("repertorio").stage, "choose");
  assert.equal(parseRoute("propias").instrument, "piano");
});

test("guitar category, creation and duplicate links preserve their instrument", () => {
  assert.deepEqual(parseRoute("guitarra/propias"), {instrument: "guitarra", stage: "library", category: "propias"});
  assert.deepEqual(parseRoute("guitarra/covers/nueva"), {instrument: "guitarra", stage: "compose", category: "covers"});
  assert.deepEqual(parseRoute("guitarra/covers/42/duplicar"), {instrument: "guitarra", stage: "compose", category: "covers", songId: "42", duplicate: true});
  assert.equal(parseRoute("guitarra").stage, "choose");
});

test("home and unknown links resolve to the instrument chooser's home", () => {
  for (const hash of ["", "inicio", "desconocido"]) {
    assert.equal(parseRoute(hash).stage, "home");
    assert.equal(parseRoute(hash).instrument, "piano");
  }
});
