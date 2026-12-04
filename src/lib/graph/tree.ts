/**
 * Pure file-path -> folder-tree projection.
 *
 * The repository view keeps symbols out of the first paint. This module is the
 * only place that knows how a slash-separated path becomes a folder node, so
 * the layout, rollup and canvas layers can share the same ids and counts.
 */
import type { GraphViewNode } from "./types";

export interface FileTreeInput {
  path: string;
  /** Symbols discovered in this file; defaults to 0 when unknown. */
  symbolCount?: number;
}

export interface FileNode {
  id: string;
  path: string;
  name: string;
  folderId: string;
  symbolCount: number;
}

export interface FolderNode {
  id: string;
  path: string;
  name: string;
  parentId: string | null;
  depth: number;
  childFolders: FolderNode[];
  files: FileNode[];
  fileCount: number;
  symbolCount: number;
}

export interface FileTree {
  rootName: string;
  root: FolderNode;
  folders: FolderNode[];
  files: FileNode[];
}

export function normalizeFilePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
}

export function folderId(path: string): string {
  return `folder:${normalizeFilePath(path)}`;
}

export function fileId(path: string): string {
  return `file:${normalizeFilePath(path)}`;
}

/** Folder containing a file; the tree root is `""`. */
export function folderPathOf(filePath: string): string {
  const path = normalizeFilePath(filePath);
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

function symbolCount(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value as number)) : 0;
}

export function baseName(path: string): string {
  const normalized = normalizeFilePath(path);
  return normalized.slice(normalized.lastIndexOf("/") + 1) || normalized;
}

/**
 * Build a sorted, counted folder tree. Duplicate file paths are merged and
 * their symbol counts summed; empty paths are ignored.
 */
export function buildFileTree(files: FileTreeInput[], rootName = "repo"): FileTree {
  const root: FolderNode = {
    id: folderId(""),
    path: "",
    name: rootName,
    parentId: null,
    depth: 0,
    childFolders: [],
    files: [],
    fileCount: 0,
    symbolCount: 0,
  };
  const byPath = new Map<string, FolderNode>([["", root]]);
  const fileByPath = new Map<string, FileNode>();

  const ensureFolder = (path: string): FolderNode => {
    const normalized = normalizeFilePath(path);
    const existing = byPath.get(normalized);
    if (existing) return existing;
    const parent = ensureFolder(folderPathOf(normalized));
    const folder: FolderNode = {
      id: folderId(normalized),
      path: normalized,
      name: baseName(normalized),
      parentId: parent.id,
      depth: parent.depth + 1,
      childFolders: [],
      files: [],
      fileCount: 0,
      symbolCount: 0,
    };
    byPath.set(normalized, folder);
    parent.childFolders.push(folder);
    return folder;
  };

  for (const input of files) {
    const path = normalizeFilePath(input.path);
    if (!path) continue;
    const folder = ensureFolder(folderPathOf(path));
    const existing = fileByPath.get(path);
    if (existing) {
      existing.symbolCount += symbolCount(input.symbolCount);
      continue;
    }
    const file: FileNode = {
      id: fileId(path),
      path,
      name: baseName(path),
      folderId: folder.id,
      symbolCount: symbolCount(input.symbolCount),
    };
    fileByPath.set(path, file);
    folder.files.push(file);
  }

  const folders = [...byPath.values()];
  for (const folder of folders) {
    folder.childFolders.sort((a, b) => a.path.localeCompare(b.path));
    folder.files.sort((a, b) => a.path.localeCompare(b.path));
    folder.fileCount = folder.files.length;
    folder.symbolCount = folder.files.reduce((sum, file) => sum + file.symbolCount, 0);
  }

  // Bottom-up: a folder also owns its children's files/symbols.
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  for (const folder of [...folders].sort((a, b) => b.depth - a.depth)) {
    if (!folder.parentId) continue;
    const parent = byId.get(folder.parentId);
    if (!parent) continue;
    parent.fileCount += folder.fileCount;
    parent.symbolCount += folder.symbolCount;
  }

  folders.sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));
  return {
    rootName,
    root,
    folders,
    files: [...fileByPath.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/** Render folder nodes without importing any Svelte/DOM code. */
export function folderGraphNodes(tree: FileTree): GraphViewNode[] {
  return tree.folders.map((folder) => ({
    id: folder.id,
    kind: "folder",
    label: "Folder",
    name: folder.name,
    qualifiedName: folder.path || tree.rootName,
    parentFolder: folder.parentId ?? undefined,
    symbolCount: folder.symbolCount,
  }));
}

export function fileGraphNodes(tree: FileTree): GraphViewNode[] {
  return tree.files.map((file) => ({
    id: file.id,
    kind: "file",
    label: "File",
    name: file.name,
    qualifiedName: file.path,
    filePath: file.path,
    parentFolder: file.folderId,
    symbolCount: file.symbolCount,
  }));
}
