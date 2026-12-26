import type { McpAuthOptions } from "@clerk/mcp-tools/next";

const resourceUrl = process.env.MCP_RESOURCE_URL ?? "http://localhost:3000/mcp";

export const mcpAuthOptions = {
  resourceUrl,
  reporting: false,
} satisfies McpAuthOptions;
