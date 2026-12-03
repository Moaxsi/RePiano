import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, Fragment } from "react";
import { collectOptions, filterOptions } from "./select-options.js";

const option = (id, number, name) => h("option", { value: id, "data-search-number": number }, number, " ", name, " · INSTRUMENTO");

test("reads separate options inside nested fragments and arrays", () => {
  const options = collectOptions(h(Fragment, null,
    h("option", { value: "" }, "Elige una función"),
    [option(41, 1, "Cutoff"), h(Fragment, null, option(42, 2, "Resonance"))],
    false, null,
  ));
  assert.deepEqual(options.map(({ value, label }) => ({ value, label })), [
    { value: "", label: "Elige una función" },
    { value: "41", label: "1 Cutoff · INSTRUMENTO" },
    { value: "42", label: "2 Resonance · INSTRUMENTO" },
  ]);
});

test("number search finds the exact function independently of its database ID", () => {
  const options = collectOptions([option(41, 1, "Cutoff"), option(42, 2, "Resonance"), option(57, 17, "EQ Mid1 Gain"), option(61, 21, "EQ Output Level")]);
  for (const number of [1, 2, 17, 21]) {
    assert.deepEqual(filterOptions(options, ` ${number} `).map((o) => o.number), [number]);
  }
  assert.equal(filterOptions(options, "01")[0].number, 1);
  assert.equal(filterOptions(options, "RESONANCE")[0].value, "42");
  assert.deepEqual(filterOptions(options, "99"), []);
  assert.equal(filterOptions(options, "").length, 4);
});

test("preserves plain options, disabled state and existing tone search", () => {
  const options = collectOptions([
    h("option", { disabled: true, value: "" }, "Sin ajustes"),
    h("option", null, "K1"),
    h("option", { value: 802 }, 802, " · PIANO"),
  ]);
  assert.equal(options[0].disabled, true);
  assert.equal(options[1].value, "K1");
  assert.equal(filterOptions(options, "802")[0].value, "802");
});
