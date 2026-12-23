import { NextRequest, NextResponse } from "next/server";
import { describeTools, runTool, ToolError, TOOLS } from "@/lib/mcpTools";
import { enforceRateLimit, readJsonWithSizeLimit } from "@/lib/rateLimiter";
import { sanitizeErrorMessage } from "@/lib/security";
import { APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";
// A cold instance downloads and parses the whole archive first
export const maxDuration = 60;

/** Newest first. These all start with `initialize`; no session is kept between requests. */
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MAX_MESSAGE_BYTES = 16_384;

const failure = (id: unknown, code: number, message: string, status = 200) =>
  NextResponse.json({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), error: { code, message } }, { status });

/** Model Context Protocol over Streamable HTTP, so that coding agents can ask the same questions as the site. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== `https://${req.headers.get("host")}` && origin !== req.nextUrl.origin) {
    return failure(undefined, -32600, "Requests from other websites are not accepted.", 403);
  }
  const rateCheck = await enforceRateLimit(req, "general", "mcp");
  if (!rateCheck.allowed && rateCheck.response) return rateCheck.response;
  const version = req.headers.get("mcp-protocol-version");
  if (version && !VERSIONS.includes(version)) {
    return failure(undefined, -32600, `Unsupported protocol version. This server speaks ${VERSIONS.join(", ")}.`, 400);
  }

  const { data: message, errorResponse } = await readJsonWithSizeLimit<any>(req, MAX_MESSAGE_BYTES);
  if (errorResponse) return failure(null, -32700, "The message is not valid JSON, or is too large.", 400);
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0") {
    return failure(null, -32600, "Send one JSON-RPC 2.0 message.", 400);
  }
  const { id, method, params } = message;
  // Notifications and responses need no answer
  if (id === undefined || typeof method !== "string") return new NextResponse(null, { status: 202 });
  const success = (result: unknown) => NextResponse.json({ jsonrpc: "2.0", id, result });

  switch (method) {
    case "initialize":
      return success({
        protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "repopilot", title: "RepoPilot", version: APP_VERSION },
        instructions:
          "Reads public GitHub repositories. Answers come from parsing the code at one commit, not from a model, and link to exact lines. Start with where_to_start in a repository you do not know, and use what_depends_on before changing a file."
      });
    case "ping":
      return success({});
    case "tools/list":
      return success({ tools: describeTools() });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return failure(id, -32602, `Unknown tool: ${String(params?.name).slice(0, 80)}`);
      try {
        return success({ content: [{ type: "text", text: await runTool(tool, params.arguments ?? {}, req) }] });
      } catch (error) {
        const reason = error instanceof ToolError ? error.message : sanitizeErrorMessage((error as Error)?.message, "The repository could not be read.");
        return success({ content: [{ type: "text", text: reason }], isError: true });
      }
    }
    default:
      return failure(id, -32601, `Unknown method: ${method.slice(0, 80)}`);
  }
}

/** There is nothing to stream from the server's side. */
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
