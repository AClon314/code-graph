import { describe, expect, test } from "bun:test";

import {
  buildFileTree,
  fileGraphNodes,
  fileId,
  folderGraphNodes,
  folderId,
  folderPathOf,
  normalizeFilePath,
} from "../src/lib/graph/tree";

describe("file tree", () => {
  test("normalizes slashes and derives the containing folder", () => {
    expect(normalizeFilePath("./src\\lib//a.ts/")).toBe("src/lib/a.ts");
    expect(folderPathOf("src/lib/a.ts")).toBe("src/lib");
    expect(folderPathOf("main.ts")).toBe("");
    expect(fileId("src/a.ts")).toBe("file:src/a.ts");
    expect(folderId("src/lib")).toBe("folder:src/lib");
  });

  test("builds sorted folders with bottom-up file and symbol counts", () => {
    const tree = buildFileTree(
      [
        { path: "src/lib/b.ts", symbolCount: 2 },
        { path: "src/main.ts", symbolCount: 4 },
        { path: "src/lib/a.ts", symbolCount: 3 },
      ],
      "demo",
    );

    expect(tree.root.name).toBe("demo");
    expect(tree.root.fileCount).toBe(3);
    expect(tree.root.symbolCount).toBe(9);
    expect(tree.folders.map((folder) => folder.path)).toEqual(["", "src", "src/lib"]);

    const src = tree.folders.find((folder) => folder.path === "src")!;
    expect(src.fileCount).toBe(3);
    expect(src.symbolCount).toBe(9);
    expect(src.childFolders.map((folder) => folder.path)).toEqual(["src/lib"]);

    const lib = tree.folders.find((folder) => folder.path === "src/lib")!;
    expect(lib.files.map((file) => file.name)).toEqual(["a.ts", "b.ts"]);
    expect(lib.fileCount).toBe(2);
    expect(lib.symbolCount).toBe(5);
  });

  test("merges duplicate file paths and ignores empty paths", () => {
    const tree = buildFileTree([
      { path: "src/a.ts", symbolCount: 1 },
      { path: "./src/a.ts", symbolCount: 2 },
      { path: "" },
    ]);
    expect(tree.files).toHaveLength(1);
    expect(tree.files[0]).toMatchObject({ path: "src/a.ts", symbolCount: 3 });
    expect(tree.root.symbolCount).toBe(3);
  });

  test("projects folder and file graph nodes with stable parents", () => {
    const tree = buildFileTree([{ path: "src/lib/a.ts", symbolCount: 2 }]);
    const folders = folderGraphNodes(tree);
    const files = fileGraphNodes(tree);

    expect(folders.map((folder) => [folder.id, folder.kind, folder.parentFolder])).toEqual([
      [folderId(""), "folder", undefined],
      [folderId("src"), "folder", folderId("")],
      [folderId("src/lib"), "folder", folderId("src")],
    ]);
    expect(files[0]).toMatchObject({
      id: "file:src/lib/a.ts",
      kind: "file",
      label: "File",
      name: "a.ts",
      qualifiedName: "src/lib/a.ts",
      filePath: "src/lib/a.ts",
      parentFolder: folderId("src/lib"),
      symbolCount: 2,
    });
  });
});
