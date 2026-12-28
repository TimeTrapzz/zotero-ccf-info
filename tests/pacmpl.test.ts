import { equal } from "node:assert/strict";
import { it } from "node:test";
import { resolveCCFInfo } from "../src/modules/getPaperInfo";

const paper = { title: "paper", url: "journals/pacmpl/example" };

for (const [number, expected] of [
  ["PLDI", "CCF-A PLDI"],
  ["POPL", "CCF-A POPL"],
  ["OOPSLA1", "CCF-A OOPSLA"],
  [" oopsla2 ", "CCF-A OOPSLA"],
  ["ICFP", "CCF-B ICFP"],
]) {
  it(`uses the catalog rank for PACM PL issue ${number}`, () => {
    equal(resolveCCFInfo({}, "paper", [{ ...paper, number }]), expected);
  });
}

it("retains the journal for unknown issues and ignores other journals' issue labels", () => {
  for (const number of [
    undefined,
    3,
    "3",
    "Other",
    "OOPSLA Workshop",
    "PLDI2",
  ]) {
    equal(resolveCCFInfo({}, "paper", [{ ...paper, number }]), "CCF-C PACM PL");
  }
  equal(
    resolveCCFInfo({}, "paper", [
      { ...paper, number: "POPL", title: "different paper" },
      { ...paper, number: "PLDI", url: "journals/corr/preprint" },
    ]),
    "CCF-None CORR",
  );
});
