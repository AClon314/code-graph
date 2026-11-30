import { expect, test } from "bun:test";

import {
  encodeGraphPath,
  formatGraphUrl,
  parseGraphPath,
} from "../src/lib/graph/url-state";

test("the address bar keeps only the global symbol path", () => {
  expect(formatGraphUrl("demo//src/lib/user-repo.ts#UserRepo")).toBe(
    "?path=demo//src/lib/user-repo.ts%23UserRepo",
  );
});

test("slashes, colons and at signs stay readable; query separators are encoded", () => {
  expect(encodeGraphPath("/home/me/a b+c&d=e.ts#Fn")).toBe(
    "/home/me/a%20b%2Bc%26d%3De.ts%23Fn",
  );
  expect(encodeGraphPath("/C:/repo//src/a.ts#X")).toBe("/C:/repo//src/a.ts%23X");
});

test("parseGraphPath decodes the path and ignores verbose legacy params", () => {
  expect(parseGraphPath("?path=demo//src/a.ts%23Fn")).toBe("demo//src/a.ts#Fn");
  expect(parseGraphPath("?path=demo//src/a.ts#Fn")).toBe("demo//src/a.ts#Fn");
  expect(parseGraphPath("?source=cbm&project=p&symbol=p.main")).toBeNull();
  expect(parseGraphPath("")).toBeNull();
});
