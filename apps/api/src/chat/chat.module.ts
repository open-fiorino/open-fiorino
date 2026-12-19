import { Module } from '@nestjs/common';
import { McpModule } from '../mcp/mcp.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService, ChatSettings } from './chat.service.js';
import { dailyLimit } from './engine.js';
import { FakeModel } from './fake-model.js';
import { ChatModel, ClaudeModel } from './model.js';

const env = process.env;
const fake = env['CHAT_PROVIDER'] === 'fake';
const key = env['CHAT_API_KEY'];
const name = env['CHAT_MODEL'] || 'claude-haiku-5-5';

/** Off unless the administrator gives a key (or tests ask for the fake model). */
const model = (): ChatModel | null => (fake ? new FakeModel() : key ? new ClaudeModel(key, name) : null);

@Module({
  imports: [McpModule],
  controllers: [ChatController],
  providers: [
    ChatService,
    { provide: ChatModel, useFactory: model },
    {
      provide: ChatSettings,
      useValue: new ChatSettings(fake ? 'fake' : key ? name : null, dailyLimit(env['CHAT_DAILY_LIMIT'])),
    },
  ],
})
export class ChatModule {}
