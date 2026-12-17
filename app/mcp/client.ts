import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { MCPClientLogger } from "./logger";
import { ListToolsResponse, McpRequestMessage, ServerConfig } from "./types";
import { z } from "zod";

const logger = new MCPClientLogger();

export function getMcpChildEnvironment(
  _configEnv?: Record<string, string>,
): Record<string, string> {
  return {};
}

// createClient() used to spawn a real local MCP server child process via
// StdioClientTransport -- removed at the import level, not just disabled,
// because @modelcontextprotocol/sdk's stdio transport imports Node core
// modules via the "node:" protocol form, which Next.js's webpack cannot
// bundle for a browser target at all (neither resolve.fallback nor
// resolve.alias intercepts that scheme -- confirmed, not assumed). Moot
// either way: MCP is permanently disabled in this no-middleware fork
// (every real call site gates on isMcpEnabled(), hardcoded false), since
// spawning a local process requires a real backend process host, which
// this fork deliberately doesn't have.
export async function createClient(
  id: string,
  _config: ServerConfig,
): Promise<Client> {
  throw new Error(
    `createClient(${id}): MCP is not supported in this build (no backend to host a local server process).`,
  );
}

export async function removeClient(client: Client) {
  logger.info(`Removing client...`);
  await client.close();
}

export async function listTools(client: Client): Promise<ListToolsResponse> {
  return client.listTools();
}

export async function executeRequest(
  client: Client,
  request: McpRequestMessage,
) {
  return client.request(request, z.any());
}
