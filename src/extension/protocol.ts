import type {
  CbmHttpRequest,
  CbmHttpResponse,
  ExtensionConfig,
  SourceLocation,
} from "./api";
import type { ConfigPatch } from "../lib/config-write";

export type HostRequest =
  | { type: "getConfig"; id: number; backend?: "cbm" | "scip" }
  | { type: "cbmFetch"; id: number; request: CbmHttpRequest }
  | { type: "openLocation"; id: number; location: SourceLocation }
  | { type: "openSettings"; id: number; query: string }
  | { type: "restartCbm"; id: number }
  | { type: "writeConfig"; id: number; path: string; patch: ConfigPatch }
  | { type: "status"; message: string; kind?: "info" | "error" };

export type HostResponse =
  | { type: "config"; id: number; config: ExtensionConfig }
  | { type: "cbmResponse"; id: number; response: CbmHttpResponse }
  | { type: "opened"; id: number }
  | { type: "settingsOpened"; id: number }
  | { type: "restarted"; id: number }
  | { type: "configWritten"; id: number }
  | { type: "failed"; id: number; message: string };
