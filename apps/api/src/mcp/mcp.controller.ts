import { Controller, Delete, Get, HttpException, Post, Req, Res } from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Response } from 'express';
import { type AuthedRequest, TokenAuth } from '../auth/auth.guard.js';
import { EVERYONE, Roles } from '../common/access.js';
import { MCP_PATHS } from '../common/api-path.js';
import { McpTools } from './mcp-tools.service.js';

/** MCP over Streamable HTTP, without sessions: every request stands on its own. */
@TokenAuth()
@Roles(...EVERYONE)
@Controller(MCP_PATHS)
export class McpController {
  constructor(private readonly tools: McpTools) {}

  @Post()
  async handle(@Req() req: AuthedRequest, @Res() res: Response) {
    const server = this.tools.serverFor(req.user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  @Get()
  noStream() {
    throw new HttpException('Method Not Allowed', 405);
  }

  @Delete()
  noSession() {
    throw new HttpException('Method Not Allowed', 405);
  }
}
